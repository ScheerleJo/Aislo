import {
  CATEGORY_IDS,
  MIN_ITEMS_TO_LEARN,
  chainTemplate,
  updateRank,
  type CategoryId,
  type ChainId,
  type StoreCategory,
  type StoreDto,
  type StoreLayoutDto,
  type TripDto,
} from "@aislo/shared";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { Db } from "./db/index.js";
import { listItems, products, shoppingTrips, storeProductRanks, stores } from "./db/schema.js";
import { ApiError } from "./errors.js";

/**
 * Gespeicherte Reihenfolge an die aktuellen Kategorien anpassen: unbekannte
 * entfernen, neu hinzugekommene ans Ende (sichtbar).
 */
function normalizeCategories(stored: { id: string; hidden: boolean }[]): StoreCategory[] {
  const known = new Set<string>(CATEGORY_IDS);
  const seen = new Set<string>();
  const result: StoreCategory[] = [];
  for (const c of stored) {
    if (known.has(c.id) && !seen.has(c.id)) {
      seen.add(c.id);
      result.push({ id: c.id as CategoryId, hidden: c.hidden });
    }
  }
  for (const id of CATEGORY_IDS) if (!seen.has(id)) result.push({ id, hidden: false });
  return result;
}

type StoreRow = typeof stores.$inferSelect;
function toDto(row: StoreRow): StoreDto {
  return {
    id: row.id,
    name: row.name,
    chain: row.chain as ChainId,
    categories: normalizeCategories(row.categories),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  };
}

async function getStoreRow(db: Db, householdId: string, id: string): Promise<StoreRow> {
  const [row] = await db
    .select()
    .from(stores)
    .where(and(eq(stores.id, id), eq(stores.householdId, householdId)))
    .limit(1);
  if (!row) throw new ApiError(404, "not_found", "Diese Filiale gibt es nicht (mehr).");
  return row;
}

export async function listStores(db: Db, householdId: string): Promise<StoreDto[]> {
  const rows = await db
    .select()
    .from(stores)
    .where(eq(stores.householdId, householdId))
    .orderBy(sql`${stores.lastUsedAt} desc nulls last`, asc(stores.createdAt));
  return rows.map(toDto);
}

export async function createStore(
  db: Db,
  householdId: string,
  input: { name: string; chain: ChainId; copyFrom?: string },
): Promise<StoreDto> {
  const categories = input.copyFrom
    ? toDto(await getStoreRow(db, householdId, input.copyFrom)).categories
    : chainTemplate(input.chain);
  const [row] = await db
    .insert(stores)
    .values({ householdId, name: input.name, chain: input.chain, categories })
    .returning();
  return toDto(row!);
}

export async function updateStore(
  db: Db,
  householdId: string,
  id: string,
  update: { name?: string; categories?: StoreCategory[] },
): Promise<StoreDto> {
  await getStoreRow(db, householdId, id);
  const [row] = await db.update(stores).set(update).where(eq(stores.id, id)).returning();
  return toDto(row!);
}

export async function deleteStore(db: Db, householdId: string, id: string) {
  await getStoreRow(db, householdId, id);
  await db.delete(stores).where(eq(stores.id, id));
}

export async function getLayout(db: Db, householdId: string, id: string): Promise<StoreLayoutDto> {
  const store = toDto(await getStoreRow(db, householdId, id));
  const ranks = await db
    .select({
      productId: storeProductRanks.productId,
      categoryId: products.categoryId,
      avgRank: storeProductRanks.avgRank,
      samples: storeProductRanks.samples,
    })
    .from(storeProductRanks)
    .innerJoin(products, eq(products.id, storeProductRanks.productId))
    .where(eq(storeProductRanks.storeId, id));
  return { store, ranks: ranks.map((r) => ({ ...r, categoryId: r.categoryId as CategoryId })) };
}

/** Zeitstempel vom Gerät nur übernehmen, wenn er plausibel ist (Uhr falsch gestellt …). */
export function plausibleTime(value: string | undefined, now = new Date()): Date {
  if (!value) return now;
  const t = new Date(value);
  const age = now.getTime() - t.getTime();
  if (Number.isNaN(age) || age < -60_000 || age > 7 * 24 * 3600_000) return now;
  return t;
}

function tripDto(row: typeof shoppingTrips.$inferSelect): TripDto {
  return {
    id: row.id,
    storeId: row.storeId,
    startedAt: row.startedAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
  };
}

/** Startet einen Einkauf. Idempotent: dieselbe ID (erneut gesendet) liefert denselben Einkauf. */
export async function startTrip(
  db: Db,
  householdId: string,
  userId: string,
  input: { id: string; storeId: string; startedAt?: string },
): Promise<TripDto> {
  await getStoreRow(db, householdId, input.storeId);
  const startedAt = plausibleTime(input.startedAt);
  await db
    .insert(shoppingTrips)
    .values({ id: input.id, householdId, storeId: input.storeId, startedBy: userId, startedAt })
    .onConflictDoNothing();
  const [trip] = await db
    .select()
    .from(shoppingTrips)
    .where(and(eq(shoppingTrips.id, input.id), eq(shoppingTrips.householdId, householdId)))
    .limit(1);
  if (!trip) throw new ApiError(409, "validation_failed", "Diese Einkaufs-ID ist bereits vergeben.");
  await db.update(stores).set({ lastUsedAt: startedAt }).where(eq(stores.id, input.storeId));
  return tripDto(trip);
}

/**
 * Schließt einen Einkauf ab und lernt aus der Reihenfolge, in der abgehakt
 * wurde: Rang 0 = zuerst, 1 = zuletzt; gleitender Mittelwert pro Produkt
 * und Filiale. Kurze Einkäufe (wenige Artikel) zählen nicht.
 */
export async function finishTrip(
  db: Db,
  householdId: string,
  id: string,
  finishedAt?: string,
): Promise<{ trip: TripDto; learned: number }> {
  return db.transaction(async (tx) => {
    const [trip] = await tx
      .select()
      .from(shoppingTrips)
      .where(and(eq(shoppingTrips.id, id), eq(shoppingTrips.householdId, householdId)))
      .for("update")
      .limit(1);
    if (!trip) throw new ApiError(404, "not_found", "Diesen Einkauf gibt es nicht.");
    if (trip.finishedAt) return { trip: tripDto(trip), learned: 0 };

    const checked = await tx
      .select({ productId: listItems.productId })
      .from(listItems)
      .where(and(eq(listItems.checkedTripId, id), eq(listItems.householdId, householdId)))
      .orderBy(asc(listItems.checkedAt));
    // Ein Produkt zählt nur mit seinem ersten Haken.
    const order = [...new Set(checked.map((c) => c.productId))];

    let learned = 0;
    if (order.length >= MIN_ITEMS_TO_LEARN) {
      const previous = await tx
        .select()
        .from(storeProductRanks)
        .where(eq(storeProductRanks.storeId, trip.storeId));
      const byProduct = new Map(previous.map((p) => [p.productId, p]));
      for (const [i, productId] of order.entries()) {
        const next = updateRank(byProduct.get(productId) ?? null, i / (order.length - 1));
        await tx
          .insert(storeProductRanks)
          .values({ storeId: trip.storeId, productId, ...next })
          .onConflictDoUpdate({
            target: [storeProductRanks.storeId, storeProductRanks.productId],
            set: { ...next, updatedAt: new Date() },
          });
        learned++;
      }
    }
    const [done] = await tx
      .update(shoppingTrips)
      .set({ finishedAt: plausibleTime(finishedAt) })
      .where(eq(shoppingTrips.id, id))
      .returning();
    return { trip: tripDto(done!), learned };
  });
}

export async function latestTrip(db: Db, householdId: string, userId: string): Promise<TripDto | null> {
  const [trip] = await db
    .select()
    .from(shoppingTrips)
    .where(and(eq(shoppingTrips.householdId, householdId), eq(shoppingTrips.startedBy, userId)))
    .orderBy(desc(shoppingTrips.startedAt))
    .limit(1);
  return trip ? tripDto(trip) : null;
}
