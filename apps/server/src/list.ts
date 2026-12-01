import {
  displayName,
  guessCategory,
  mergeAmounts,
  parseItemText,
  productKey,
  type CategoryId,
  type ListItemDto,
  type ProductDto,
} from "@aislo/shared";
import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "./db/index.js";
import { listItems, products, users } from "./db/schema.js";
import { ApiError } from "./errors.js";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Executor = Db | Tx;

const itemColumns = {
  id: listItems.id,
  productId: listItems.productId,
  productName: products.name,
  categoryId: products.categoryId,
  quantity: listItems.quantity,
  unit: listItems.unit,
  note: listItems.note,
  checkedAt: listItems.checkedAt,
  checkedBy: users.displayName,
  createdAt: listItems.createdAt,
  updatedAt: listItems.updatedAt,
};

type ItemRow = {
  id: string;
  productId: string;
  productName: string;
  categoryId: string;
  quantity: number | null;
  unit: string | null;
  note: string | null;
  checkedAt: Date | null;
  checkedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
};

function toDto(row: ItemRow): ListItemDto {
  return {
    id: row.id,
    productId: row.productId,
    name: displayName(row.productName, row.quantity, row.unit),
    categoryId: row.categoryId as CategoryId,
    quantity: row.quantity,
    unit: row.unit,
    note: row.note,
    checked: row.checkedAt !== null,
    checkedAt: row.checkedAt?.toISOString() ?? null,
    checkedBy: row.checkedAt ? row.checkedBy : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function selectItems(db: Executor) {
  return db
    .select(itemColumns)
    .from(listItems)
    .innerJoin(products, eq(products.id, listItems.productId))
    .leftJoin(users, eq(users.id, listItems.checkedBy));
}

export async function getItem(db: Executor, householdId: string, id: string): Promise<ListItemDto> {
  const [row] = await selectItems(db)
    .where(and(eq(listItems.id, id), eq(listItems.householdId, householdId)))
    .limit(1);
  if (!row) throw new ApiError(404, "not_found", "Diesen Eintrag gibt es nicht (mehr).");
  return toDto(row);
}

export async function getList(db: Db, householdId: string): Promise<ListItemDto[]> {
  const rows = await selectItems(db)
    .where(eq(listItems.householdId, householdId))
    .orderBy(asc(listItems.createdAt));
  return rows.map(toDto);
}

export async function getProducts(db: Db, householdId: string): Promise<ProductDto[]> {
  const rows = await db
    .select({
      id: products.id,
      name: products.name,
      categoryId: products.categoryId,
      useCount: products.useCount,
    })
    .from(products)
    .where(eq(products.householdId, householdId))
    .orderBy(desc(products.useCount), desc(products.lastUsedAt))
    .limit(1000);
  return rows.map((r) => ({ ...r, categoryId: r.categoryId as CategoryId }));
}

/**
 * Legt das Produkt an oder zählt es hoch. Die Zeile bleibt bis zum Ende der
 * Transaktion gesperrt, sodass zwei gleichzeitige "Milch" nicht zu zwei
 * Einträgen führen.
 */
async function upsertProduct(tx: Tx, householdId: string, name: string, unit: string | null) {
  const [product] = await tx
    .insert(products)
    .values({
      householdId,
      key: productKey(name, unit),
      name,
      categoryId: guessCategory(name, unit),
      useCount: 1,
    })
    .onConflictDoUpdate({
      target: [products.householdId, products.key],
      set: { useCount: sql`${products.useCount} + 1`, lastUsedAt: sql`now()` },
    })
    .returning({ id: products.id });
  return product!.id;
}

function combineNotes(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b || a.includes(b)) return a;
  return `${a}; ${b}`;
}

export async function addItem(
  db: Db,
  householdId: string,
  userId: string,
  text: string,
  clientId?: string,
): Promise<{ item: ListItemDto; merged: boolean }> {
  if (clientId) {
    // Wiederholte Anfrage (z. B. nach Verbindungsabbruch): nicht doppelt anlegen.
    const [existing] = await db
      .select({ householdId: listItems.householdId })
      .from(listItems)
      .where(eq(listItems.id, clientId))
      .limit(1);
    if (existing) {
      if (existing.householdId !== householdId) {
        throw new ApiError(409, "validation_failed", "Diese ID ist bereits vergeben.");
      }
      return { item: await getItem(db, householdId, clientId), merged: false };
    }
  }

  const parsed = parseItemText(text);
  return db.transaction(async (tx) => {
    const productId = await upsertProduct(tx, householdId, parsed.name, parsed.unit);
    const now = new Date();

    // 1. In einen offenen Eintrag desselben Produkts einrechnen.
    const open = await tx
      .select()
      .from(listItems)
      .where(
        and(
          eq(listItems.householdId, householdId),
          eq(listItems.productId, productId),
          isNull(listItems.checkedAt),
        ),
      )
      .orderBy(asc(listItems.createdAt));
    for (const candidate of open) {
      const merged = mergeAmounts(candidate, parsed);
      if (!merged) continue;
      await tx
        .update(listItems)
        .set({ ...merged, note: combineNotes(candidate.note, parsed.note), updatedAt: now })
        .where(eq(listItems.id, candidate.id));
      return { item: await getItem(tx, householdId, candidate.id), merged: true };
    }

    // 2. Einen schon abgehakten Eintrag wiederverwenden, statt die Liste zu füllen.
    if (open.length === 0) {
      const [done] = await tx
        .select({ id: listItems.id })
        .from(listItems)
        .where(
          and(
            eq(listItems.householdId, householdId),
            eq(listItems.productId, productId),
            isNotNull(listItems.checkedAt),
          ),
        )
        .orderBy(desc(listItems.checkedAt))
        .limit(1);
      if (done) {
        await tx
          .update(listItems)
          .set({
            quantity: parsed.quantity,
            unit: parsed.unit,
            note: parsed.note,
            checkedAt: null,
            checkedBy: null,
            updatedAt: now,
          })
          .where(eq(listItems.id, done.id));
        return { item: await getItem(tx, householdId, done.id), merged: false };
      }
    }

    // 3. Neuer Eintrag.
    const [created] = await tx
      .insert(listItems)
      .values({
        ...(clientId ? { id: clientId } : {}),
        householdId,
        productId,
        quantity: parsed.quantity,
        unit: parsed.unit,
        note: parsed.note,
        createdBy: userId,
      })
      .returning({ id: listItems.id });
    return { item: await getItem(tx, householdId, created!.id), merged: false };
  });
}

export interface ItemUpdate {
  checked?: boolean;
  text?: string;
  note?: string | null;
  categoryId?: CategoryId;
}

export async function updateItem(
  db: Db,
  householdId: string,
  userId: string,
  id: string,
  update: ItemUpdate,
): Promise<ListItemDto> {
  return db.transaction(async (tx) => {
    const [item] = await tx
      .select()
      .from(listItems)
      .where(and(eq(listItems.id, id), eq(listItems.householdId, householdId)))
      .limit(1);
    if (!item) throw new ApiError(404, "not_found", "Diesen Eintrag gibt es nicht (mehr).");

    const set: Partial<typeof listItems.$inferInsert> = { updatedAt: new Date() };
    if (update.checked !== undefined) {
      // Abhaken ist idempotent: doppelt abhaken ändert den Zeitpunkt nicht.
      if (update.checked && !item.checkedAt) {
        set.checkedAt = new Date();
        set.checkedBy = userId;
      } else if (!update.checked) {
        set.checkedAt = null;
        set.checkedBy = null;
      }
    }
    if (update.text !== undefined) {
      const parsed = parseItemText(update.text);
      set.productId = await upsertProduct(tx, householdId, parsed.name, parsed.unit);
      set.quantity = parsed.quantity;
      set.unit = parsed.unit;
      if (parsed.note !== null) set.note = parsed.note;
    }
    if (update.note !== undefined) set.note = update.note || null;
    if (update.categoryId !== undefined) {
      // Gilt für das Produkt im ganzen Haushalt, auch für künftige Einträge.
      await tx
        .update(products)
        .set({ categoryId: update.categoryId, categoryOverridden: true })
        .where(and(eq(products.id, set.productId ?? item.productId), eq(products.householdId, householdId)));
    }
    await tx.update(listItems).set(set).where(eq(listItems.id, id));
    return getItem(tx, householdId, id);
  });
}

export async function deleteItem(db: Db, householdId: string, id: string) {
  const deleted = await db
    .delete(listItems)
    .where(and(eq(listItems.id, id), eq(listItems.householdId, householdId)))
    .returning({ id: listItems.id });
  if (deleted.length === 0) throw new ApiError(404, "not_found", "Diesen Eintrag gibt es nicht (mehr).");
}

export async function clearChecked(db: Db, householdId: string): Promise<number> {
  const deleted = await db
    .delete(listItems)
    .where(and(eq(listItems.householdId, householdId), isNotNull(listItems.checkedAt)))
    .returning({ id: listItems.id });
  return deleted.length;
}
