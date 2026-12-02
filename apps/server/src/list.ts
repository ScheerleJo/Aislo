import {
  displayName,
  guessCategory,
  mergeAmounts,
  parseItemText,
  productKey,
  type CategoryId,
  type ListItemDto,
  type ParsedItem,
  type ProductDto,
} from "@aislo/shared";
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "./db/index.js";
import { itemSources, listItems, products, recipes, users } from "./db/schema.js";
import { ApiError } from "./errors.js";
import { plausibleTime } from "./stores.js";

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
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

type Sources = Map<string, { recipeId: string; title: string }[]>;

async function loadSources(db: Executor, itemIds: string[]): Promise<Sources> {
  const map: Sources = new Map();
  if (itemIds.length === 0) return map;
  const rows = await db
    .selectDistinct({ itemId: itemSources.listItemId, recipeId: recipes.id, title: recipes.title })
    .from(itemSources)
    .innerJoin(recipes, eq(recipes.id, itemSources.recipeId))
    .where(inArray(itemSources.listItemId, itemIds));
  for (const r of rows) {
    const list = map.get(r.itemId) ?? [];
    list.push({ recipeId: r.recipeId, title: r.title });
    map.set(r.itemId, list);
  }
  return map;
}

function toDto(row: ItemRow, sources: Sources): ListItemDto {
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
    sources: sources.get(row.id) ?? [],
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
  return toDto(row, await loadSources(db, [row.id]));
}

export async function getList(db: Db, householdId: string): Promise<ListItemDto[]> {
  const rows = await selectItems(db)
    .where(eq(listItems.householdId, householdId))
    .orderBy(asc(listItems.createdAt));
  const sources = await loadSources(db, rows.map((r) => r.id));
  return rows.map((r) => toDto(r, sources));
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

/** Gegenstück zu combineNotes: entfernt einen Notiz-Teil wieder. */
function removeNote(note: string | null, part: string | null): string | null {
  if (!note || !part) return note;
  const rest = note
    .split("; ")
    .filter((p) => p !== part)
    .join("; ");
  return rest || null;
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
  return db.transaction(async (tx) => {
    const result = await addParsedItem(tx, householdId, userId, parseItemText(text), { clientId });
    return { item: await getItem(tx, householdId, result.id), merged: result.merged };
  });
}

/** Mehrere Zeilen auf einmal (z. B. abfotografierter Einkaufszettel), in einer Transaktion. */
export async function addItems(db: Db, householdId: string, userId: string, texts: string[]) {
  return db.transaction(async (tx) => {
    let added = 0;
    let merged = 0;
    for (const text of texts) {
      const result = await addParsedItem(tx, householdId, userId, parseItemText(text));
      if (result.merged) merged++;
      else added++;
    }
    return { added, merged };
  });
}

/**
 * Fügt einen bereits zerlegten Eintrag hinzu (auch für Rezept-Zutaten).
 * Mit `recipeId` wird der Anteil des Rezepts vermerkt, damit er sich später
 * wieder abziehen lässt.
 */
export async function addParsedItem(
  tx: Tx,
  householdId: string,
  userId: string,
  parsed: ParsedItem,
  { clientId, recipeId }: { clientId?: string; recipeId?: string } = {},
): Promise<{ id: string; merged: boolean }> {
  const productId = await upsertProduct(tx, householdId, parsed.name, parsed.unit);
  const now = new Date();
  const share = { quantity: parsed.quantity, unit: parsed.unit };
  const recordSource = async (listItemId: string) => {
    if (recipeId) await tx.insert(itemSources).values({ listItemId, recipeId, ...share, note: parsed.note });
  };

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
    await recordSource(candidate.id);
    return { id: candidate.id, merged: true };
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
      await tx.delete(itemSources).where(eq(itemSources.listItemId, done.id));
      await tx
        .update(listItems)
        .set({ ...share, note: parsed.note, checkedAt: null, checkedBy: null, checkedTripId: null, updatedAt: now })
        .where(eq(listItems.id, done.id));
      await recordSource(done.id);
      return { id: done.id, merged: false };
    }
  }

  // 3. Neuer Eintrag.
  const [created] = await tx
    .insert(listItems)
    .values({
      ...(clientId ? { id: clientId } : {}),
      householdId,
      productId,
      ...share,
      note: parsed.note,
      createdBy: userId,
    })
    .returning({ id: listItems.id });
  await recordSource(created!.id);
  return { id: created!.id, merged: false };
}

/**
 * Nimmt die Anteile eines Rezepts wieder von der Liste: zieht die Menge ab
 * oder löscht den Eintrag, wenn nichts anderes mehr daran hängt.
 * Abgehakte Einträge bleiben, wie sie sind.
 */
export async function removeRecipeShares(tx: Tx, householdId: string, recipeId: string): Promise<number> {
  const shares = await tx
    .select({
      sourceId: itemSources.id,
      itemId: listItems.id,
      itemQuantity: listItems.quantity,
      itemUnit: listItems.unit,
      itemNote: listItems.note,
      shareQuantity: itemSources.quantity,
      shareUnit: itemSources.unit,
      shareNote: itemSources.note,
    })
    .from(itemSources)
    .innerJoin(listItems, eq(listItems.id, itemSources.listItemId))
    .where(
      and(
        eq(itemSources.recipeId, recipeId),
        eq(listItems.householdId, householdId),
        isNull(listItems.checkedAt),
      ),
    );
  let changed = 0;
  for (const share of shares) {
    const [{ others } = { others: 0 }] = await tx
      .select({ others: sql<number>`count(*)::int` })
      .from(itemSources)
      .where(and(eq(itemSources.listItemId, share.itemId), sql`${itemSources.id} <> ${share.sourceId}`));
    // Wie beim Zusammenfassen: Stück ohne Angabe zählt als 1.
    const isCount = share.itemUnit === null && share.shareUnit === null;
    const itemQty = isCount ? share.itemQuantity ?? 1 : share.itemQuantity;
    const shareQty = isCount ? share.shareQuantity ?? 1 : share.shareQuantity;
    const sameUnit = share.itemUnit === share.shareUnit && itemQty !== null && shareQty !== null;
    const rest = sameUnit ? Math.round((itemQty! - shareQty!) * 1000) / 1000 : null;

    if ((rest !== null && rest <= 0) || (rest === null && others === 0)) {
      await tx.delete(listItems).where(eq(listItems.id, share.itemId));
    } else {
      await tx
        .update(listItems)
        .set({
          ...(rest !== null ? { quantity: rest } : {}),
          note: removeNote(share.itemNote, share.shareNote),
          updatedAt: new Date(),
        })
        .where(eq(listItems.id, share.itemId));
      await tx.delete(itemSources).where(eq(itemSources.id, share.sourceId));
    }
    changed++;
  }
  return changed;
}

export interface ItemUpdate {
  checked?: boolean;
  checkedAt?: string;
  tripId?: string;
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
        // Offline abgehakt: Zeitpunkt vom Gerät, damit die Reihenfolge stimmt.
        set.checkedAt = plausibleTime(update.checkedAt);
        set.checkedBy = userId;
        set.checkedTripId = update.tripId ?? null;
      } else if (!update.checked) {
        set.checkedAt = null;
        set.checkedBy = null;
        set.checkedTripId = null;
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
