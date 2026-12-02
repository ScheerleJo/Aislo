import { z } from "zod";
import { CATEGORIES, CATEGORY_IDS, categoryOrder, type CategoryId } from "./categories.js";
import type { ListItemDto } from "./list.js";

export const CHAINS = [
  { id: "rewe", name: "Rewe" },
  { id: "edeka", name: "Edeka" },
  { id: "penny", name: "Penny" },
  { id: "discounter", name: "Aldi / Lidl / Netto" },
  { id: "kaufland", name: "Kaufland" },
  { id: "dm", name: "dm" },
  { id: "rossmann", name: "Rossmann" },
  { id: "sonstige", name: "Anderer Laden" },
] as const;
export type ChainId = (typeof CHAINS)[number]["id"];
export const CHAIN_IDS = CHAINS.map((c) => c.id) as [ChainId, ...ChainId[]];

const SUPERMARKET: CategoryId[] = [
  "obst-gemuese", "brot", "fleisch-fisch", "kaese", "kuehlregal", "nudeln-reis", "konserven",
  "gewuerze", "backen", "fruehstueck", "snacks", "getraenke", "drogerie", "tiefkuehl", "sonstiges",
];
const DISCOUNTER: CategoryId[] = [
  "obst-gemuese", "brot", "kuehlregal", "kaese", "fleisch-fisch", "nudeln-reis", "konserven",
  "gewuerze", "backen", "fruehstueck", "snacks", "drogerie", "getraenke", "tiefkuehl", "sonstiges",
];
const DRUGSTORE: CategoryId[] = [
  "drogerie", "fruehstueck", "nudeln-reis", "backen", "snacks", "getraenke", "sonstiges",
];

/**
 * Geschätzte Laufwege je Kette. Jede Filiale startet damit und wird an den
 * echten Laden angepasst; Drogerien führen nur einen Teil der Kategorien.
 */
export function chainTemplate(chain: ChainId): StoreCategory[] {
  const order =
    chain === "penny" || chain === "discounter" ? DISCOUNTER : chain === "dm" || chain === "rossmann" ? DRUGSTORE : SUPERMARKET;
  const rest = CATEGORIES.map((c) => c.id).filter((id) => !order.includes(id));
  return [
    ...order.map((id) => ({ id, hidden: false })),
    // Kategorien, die es in diesem Laden nicht gibt, stehen ausgeblendet am Ende.
    ...rest.map((id) => ({ id, hidden: true })),
  ];
}

export interface StoreCategory {
  id: CategoryId;
  /** true = gibt es in diesem Laden nicht; Einträge stehen unter "Nicht hier". */
  hidden: boolean;
}

export interface StoreDto {
  id: string;
  name: string;
  chain: ChainId;
  categories: StoreCategory[];
  lastUsedAt: string | null;
}

export interface ProductRankDto {
  productId: string;
  /** Kategorie des Produkts (für die übliche Position jeder Kategorie). */
  categoryId: CategoryId;
  /** 0 = wird in dieser Filiale zuerst abgehakt, 1 = zuletzt. */
  avgRank: number;
  samples: number;
}

export interface StoreLayoutDto {
  store: StoreDto;
  ranks: ProductRankDto[];
}

export interface TripDto {
  id: string;
  storeId: string;
  startedAt: string;
  finishedAt: string | null;
}

export const storeCategoriesSchema = z
  .array(z.object({ id: z.enum(CATEGORY_IDS), hidden: z.boolean() }))
  .refine((list) => new Set(list.map((c) => c.id)).size === list.length && list.length === CATEGORY_IDS.length, {
    error: "Jede Kategorie muss genau einmal vorkommen.",
  });

export const createStoreRequestSchema = z.object({
  name: z.string().trim().min(1, { error: "Bitte einen Namen eingeben." }).max(60),
  chain: z.enum(CHAIN_IDS),
  /** Reihenfolge einer anderen Filiale übernehmen statt der Ketten-Vorlage. */
  copyFrom: z.uuid().optional(),
});

export const updateStoreRequestSchema = z
  .object({ name: z.string().trim().min(1).max(60), categories: storeCategoriesSchema })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { error: "Keine Änderung angegeben." });

export const startTripRequestSchema = z.object({ id: z.uuid(), storeId: z.uuid(), startedAt: z.iso.datetime().optional() });

/** Mindestens so viele Abhak-Vorgänge, bevor ein Produkt Kategoriegrenzen verschiebt. */
export const MOVE_AFTER_SAMPLES = 3;
/** Gewicht eines neuen Einkaufs im gleitenden Mittelwert. */
export const LEARNING_RATE = 0.3;
/** Einkäufe mit weniger abgehakten Artikeln sagen wenig über den Laufweg. */
export const MIN_ITEMS_TO_LEARN = 5;

/** Neuer gleitender Mittelwert nach einem Einkauf. */
export function updateRank(prev: { avgRank: number; samples: number } | null, rank: number) {
  if (!prev || prev.samples === 0) return { avgRank: rank, samples: 1 };
  return { avgRank: prev.avgRank * (1 - LEARNING_RATE) + rank * LEARNING_RATE, samples: prev.samples + 1 };
}

export interface ShoppingGroup {
  categoryId: CategoryId;
  items: ListItemDto[];
}

export interface ShoppingView {
  /** Offene Einträge in Laufweg-Reihenfolge, nach (wirksamer) Kategorie gruppiert. */
  groups: ShoppingGroup[];
  /** Offene Einträge, deren Kategorie es in diesem Laden nicht gibt. */
  elsewhere: ListItemDto[];
  /** Abgehakt, zuletzt abgehakte zuerst. */
  done: ListItemDto[];
}

/**
 * Sortiert die Liste für eine Filiale.
 *  1. Kategorien in der Reihenfolge der Filiale.
 *  2. Innerhalb einer Kategorie nach gelerntem Rang; Neues ans Ende.
 *  3. Produkte mit genug Erfahrung (MOVE_AFTER_SAMPLES) wandern in die
 *     Kategorie, deren übliche Position ihrem Rang am nächsten liegt
 *     (z. B. Butter, die in dieser Filiale bei den Backzutaten liegt).
 */
export function sortForStore(items: ListItemDto[], layout: StoreLayoutDto): ShoppingView {
  const position = new Map(layout.store.categories.map((c, i) => [c.id, i]));
  const hidden = new Set(layout.store.categories.filter((c) => c.hidden).map((c) => c.id));
  const rank = new Map(layout.ranks.map((r) => [r.productId, r]));

  // Übliche Position jeder Kategorie in dieser Filiale = Mittel der gelernten
  // Ränge aller Produkte dieser Kategorie (auch solcher, die gerade nicht
  // auf der Liste stehen).
  const sums = new Map<CategoryId, { sum: number; n: number }>();
  for (const r of layout.ranks) {
    const s = sums.get(r.categoryId) ?? { sum: 0, n: 0 };
    s.sum += r.avgRank;
    s.n += 1;
    sums.set(r.categoryId, s);
  }
  const typical = new Map([...sums].map(([id, s]) => [id, s.sum / s.n]));

  const effectiveCategory = (item: ListItemDto): CategoryId => {
    const r = rank.get(item.productId);
    if (!r || r.samples < MOVE_AFTER_SAMPLES || typical.size < 2) return item.categoryId;
    let best = item.categoryId;
    let bestDistance = Math.abs((typical.get(item.categoryId) ?? r.avgRank) - r.avgRank);
    for (const [id, pos] of typical) {
      if (hidden.has(id)) continue;
      const distance = Math.abs(pos - r.avgRank);
      // Nur bei deutlichem Unterschied umziehen, sonst springt es hin und her.
      if (distance + 0.1 < bestDistance) {
        best = id;
        bestDistance = distance;
      }
    }
    return best;
  };

  const open = items.filter((i) => !i.checked);
  const groups = new Map<CategoryId, ListItemDto[]>();
  const elsewhere: ListItemDto[] = [];
  for (const item of open) {
    const category = effectiveCategory(item);
    if (hidden.has(category)) {
      elsewhere.push(item);
      continue;
    }
    const list = groups.get(category) ?? [];
    list.push(item);
    groups.set(category, list);
  }

  const byRank = (a: ListItemDto, b: ListItemDto) => {
    const ra = rank.get(a.productId)?.avgRank;
    const rb = rank.get(b.productId)?.avgRank;
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return a.createdAt.localeCompare(b.createdAt);
  };
  const orderOf = (id: CategoryId) => position.get(id) ?? 100 + categoryOrder(id);

  return {
    groups: [...groups]
      .sort(([a], [b]) => orderOf(a) - orderOf(b))
      .map(([categoryId, list]) => ({ categoryId, items: list.sort(byRank) })),
    elsewhere: elsewhere.sort((a, b) => categoryOrder(a.categoryId) - categoryOrder(b.categoryId)),
    done: items
      .filter((i) => i.checked)
      .sort((a, b) => (b.checkedAt ?? "").localeCompare(a.checkedAt ?? "")),
  };
}
