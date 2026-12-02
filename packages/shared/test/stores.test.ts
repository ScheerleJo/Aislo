import { describe, expect, it } from "vitest";
import {
  CATEGORIES,
  chainTemplate,
  sortForStore,
  storeCategoriesSchema,
  updateRank,
  type CategoryId,
  type ListItemDto,
  type ProductRankDto,
  type StoreLayoutDto,
} from "../src/index.js";

let n = 0;
function item(name: string, categoryId: CategoryId, extra: Partial<ListItemDto> = {}): ListItemDto {
  n++;
  return {
    id: `i-${name}`,
    productId: `p-${name}`,
    name,
    categoryId,
    quantity: null,
    unit: null,
    note: null,
    checked: false,
    checkedAt: null,
    checkedBy: null,
    createdAt: `2026-12-01T10:00:${String(n).padStart(2, "0")}Z`,
    updatedAt: "2026-12-01T10:00:00Z",
    sources: [],
    ...extra,
  };
}
const rank = (name: string, categoryId: CategoryId, avgRank: number, samples = 1): ProductRankDto => ({
  productId: `p-${name}`,
  categoryId,
  avgRank,
  samples,
});
const layout = (chain: Parameters<typeof chainTemplate>[0], ranks: ProductRankDto[] = []): StoreLayoutDto => ({
  store: { id: "s", name: "Filiale", chain, categories: chainTemplate(chain), lastUsedAt: null },
  ranks,
});
const names = (view: ReturnType<typeof sortForStore>) => view.groups.flatMap((g) => g.items.map((i) => i.name));

describe("chainTemplate", () => {
  it("enthält jede Kategorie genau einmal", () => {
    for (const chain of ["rewe", "penny", "dm"] as const) {
      expect(storeCategoriesSchema.safeParse(chainTemplate(chain)).success).toBe(true);
      expect(chainTemplate(chain)).toHaveLength(CATEGORIES.length);
    }
  });
  it("blendet in Drogerien Frischware aus", () => {
    const dm = chainTemplate("dm");
    expect(dm[0]).toEqual({ id: "drogerie", hidden: false });
    expect(dm.find((c) => c.id === "obst-gemuese")?.hidden).toBe(true);
    expect(chainTemplate("rewe").every((c) => !c.hidden)).toBe(true);
  });
});

describe("sortForStore", () => {
  const list = () => [
    item("Toilettenpapier", "drogerie"),
    item("Milch", "kuehlregal"),
    item("Äpfel", "obst-gemuese"),
    item("Brot", "brot"),
    item("Butter", "kuehlregal"),
  ];

  it("folgt ohne Erfahrung der Kategorie-Reihenfolge der Filiale", () => {
    expect(names(sortForStore(list(), layout("rewe")))).toEqual(["Äpfel", "Brot", "Milch", "Butter", "Toilettenpapier"]);
  });

  it("sortiert innerhalb einer Kategorie nach gelerntem Rang, Neues ans Ende", () => {
    const view = sortForStore(
      [...list(), item("Joghurt", "kuehlregal")],
      layout("rewe", [rank("Butter", "kuehlregal", 0.4), rank("Milch", "kuehlregal", 0.6)]),
    );
    expect(view.groups.find((g) => g.categoryId === "kuehlregal")!.items.map((i) => i.name)).toEqual([
      "Butter",
      "Milch",
      "Joghurt",
    ]);
  });

  it("verschiebt Produkte mit genug Erfahrung in die passende Kategorie", () => {
    // In dieser Filiale liegt Butter bei den Backzutaten (spät im Laden).
    const ranks = [
      rank("Äpfel", "obst-gemuese", 0.05, 4),
      rank("Milch", "kuehlregal", 0.3, 4),
      rank("Sahne", "kuehlregal", 0.32, 4),
      rank("Mehl", "backen", 0.75, 4),
      rank("Butter", "kuehlregal", 0.78, 3),
    ];
    const view = sortForStore([...list(), item("Mehl", "backen")], layout("rewe", ranks));
    const backen = view.groups.find((g) => g.categoryId === "backen")!;
    expect(backen.items.map((i) => i.name)).toEqual(["Mehl", "Butter"]);
    expect(view.groups.find((g) => g.categoryId === "kuehlregal")!.items.map((i) => i.name)).toEqual(["Milch"]);
  });

  it("verschiebt bei zu wenig Erfahrung noch nicht", () => {
    const ranks = [rank("Milch", "kuehlregal", 0.3, 4), rank("Mehl", "backen", 0.75, 4), rank("Butter", "kuehlregal", 0.78, 2)];
    const view = sortForStore(list(), layout("rewe", ranks));
    expect(view.groups.find((g) => g.categoryId === "kuehlregal")!.items.map((i) => i.name)).toEqual(["Milch", "Butter"]);
  });

  it("legt in Drogerien Lebensmittel unter 'Nicht hier'", () => {
    const view = sortForStore(list(), layout("dm"));
    expect(names(view)).toEqual(["Toilettenpapier"]);
    expect(view.elsewhere.map((i) => i.name)).toEqual(["Äpfel", "Brot", "Milch", "Butter"]);
  });

  it("zeigt Abgehaktes getrennt, zuletzt abgehakt zuerst", () => {
    const view = sortForStore(
      [
        item("Milch", "kuehlregal", { checked: true, checkedAt: "2026-12-01T10:05:00Z" }),
        item("Brot", "brot", { checked: true, checkedAt: "2026-12-01T10:07:00Z" }),
        item("Äpfel", "obst-gemuese"),
      ],
      layout("rewe"),
    );
    expect(names(view)).toEqual(["Äpfel"]);
    expect(view.done.map((i) => i.name)).toEqual(["Brot", "Milch"]);
  });
});

describe("updateRank", () => {
  it("startet mit dem ersten Rang und gewichtet neue Einkäufe mit 30 %", () => {
    const first = updateRank(null, 0.5);
    expect(first).toEqual({ avgRank: 0.5, samples: 1 });
    const second = updateRank(first, 1);
    expect(second.avgRank).toBeCloseTo(0.65);
    expect(second.samples).toBe(2);
  });
});
