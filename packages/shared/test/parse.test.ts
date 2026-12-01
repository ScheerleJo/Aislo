import { describe, expect, it } from "vitest";
import { formatQuantity, mergeAmounts, parseItemText, parseNumber } from "../src/index.js";

describe("parseItemText", () => {
  const cases: [string, { name: string; quantity: number | null; unit: string | null; note?: string | null }][] = [
    ["Milch", { name: "Milch", quantity: null, unit: null }],
    ["  Milch  ", { name: "Milch", quantity: null, unit: null }],
    ["2 Zwiebeln", { name: "Zwiebeln", quantity: 2, unit: null }],
    ["500 g Hackfleisch", { name: "Hackfleisch", quantity: 500, unit: "g" }],
    ["500g Hackfleisch", { name: "Hackfleisch", quantity: 500, unit: "g" }],
    ["1,5 kg Kartoffeln", { name: "Kartoffeln", quantity: 1500, unit: "g" }],
    ["1.5 kg Kartoffeln", { name: "Kartoffeln", quantity: 1500, unit: "g" }],
    ["1 l Milch", { name: "Milch", quantity: 1000, unit: "ml" }],
    ["200 ml Sahne", { name: "Sahne", quantity: 200, unit: "ml" }],
    ["2 Dosen Tomaten", { name: "Tomaten", quantity: 2, unit: "Dose" }],
    ["1 Pck. Backpulver", { name: "Backpulver", quantity: 1, unit: "Packung" }],
    ["3 Stück Paprika", { name: "Paprika", quantity: 3, unit: null }],
    ["2x Milch", { name: "Milch", quantity: 2, unit: null }],
    ["2 x Milch", { name: "Milch", quantity: 2, unit: null }],
    ["Milch x2", { name: "Milch", quantity: 2, unit: null }],
    ["Milch 2x", { name: "Milch", quantity: 2, unit: null }],
    ["Hackfleisch 500 g", { name: "Hackfleisch", quantity: 500, unit: "g" }],
    ["Eier 10", { name: "Eier", quantity: 10, unit: null }],
    ["3 rote Paprika", { name: "rote Paprika", quantity: 3, unit: null }],
    ["1 1/2 TL Salz", { name: "Salz", quantity: 1.5, unit: "TL" }],
    ["½ Bund Petersilie", { name: "Petersilie", quantity: 0.5, unit: "Bund" }],
    ["2-3 Zwiebeln", { name: "Zwiebeln", quantity: 3, unit: null }],
    ["1,2 bis 1,6 kg Hähnchen", { name: "Hähnchen", quantity: 1600, unit: "g" }],
    ["1 Prise Piment ((Nelkenpfeffer))", { name: "Piment", quantity: 1, unit: "Prise", note: "Nelkenpfeffer" }],
    ["ca. 300 g Mehl", { name: "Mehl", quantity: 300, unit: "g" }],
    ["Eier (Bio, 10er)", { name: "Eier", quantity: null, unit: null, note: "Bio, 10er" }],
    ["7up", { name: "7up", quantity: null, unit: null }],
    ["Ofen 2000", { name: "Ofen", quantity: 2000, unit: null }],
    ["500 g", { name: "500 g", quantity: null, unit: null }],
  ];
  it.each(cases)("%s", (input, expected) => {
    expect(parseItemText(input)).toEqual({ note: null, ...expected });
  });
});

describe("parseNumber", () => {
  it.each([
    ["3", 3], ["1,25", 1.25], ["1/4", 0.25], ["1 1/2", 1.5], ["½", 0.5], ["1½", 1.5], ["2-3", 3], ["1/0", null],
  ] as const)("%s", (input, expected) => {
    expect(parseNumber(input)).toBe(expected);
  });
});

describe("formatQuantity", () => {
  it.each([
    [null, null, ""], [3, null, "3"], [0.5, null, "½"], [500, "g", "500 g"], [1500, "g", "1,5 kg"],
    [1000, "ml", "1 l"], [250, "ml", "250 ml"], [1, "Dose", "1 Dose"], [2, "Dose", "2 Dosen"],
    [1.5, "Packung", "1½ Packungen"], [2, "EL", "2 EL"], [0.125, "TL", "⅛ TL"], [0.333, null, "⅓"],
  ] as const)("%s %s", (q, unit, expected) => {
    expect(formatQuantity(q, unit)).toBe(expected);
  });
});

describe("mergeAmounts", () => {
  it("zählt Stück zusammen, auch ohne Mengenangabe", () => {
    expect(mergeAmounts({ quantity: null, unit: null }, { quantity: null, unit: null })).toEqual({ quantity: 2, unit: null });
    expect(mergeAmounts({ quantity: 2, unit: null }, { quantity: null, unit: null })).toEqual({ quantity: 3, unit: null });
  });
  it("addiert gleiche Einheiten", () => {
    expect(mergeAmounts({ quantity: 500, unit: "g" }, { quantity: 1000, unit: "g" })).toEqual({ quantity: 1500, unit: "g" });
    expect(mergeAmounts({ quantity: 1, unit: "Dose" }, { quantity: 2, unit: "Dose" })).toEqual({ quantity: 3, unit: "Dose" });
  });
  it("übernimmt die Menge, wenn eine Seite keine hat", () => {
    expect(mergeAmounts({ quantity: null, unit: null }, { quantity: 500, unit: "g" })).toEqual({ quantity: 500, unit: "g" });
    expect(mergeAmounts({ quantity: 200, unit: "ml" }, { quantity: null, unit: null })).toEqual({ quantity: 200, unit: "ml" });
  });
  it("lässt unpassende Einheiten getrennt", () => {
    expect(mergeAmounts({ quantity: 500, unit: "g" }, { quantity: 2, unit: "Dose" })).toBeNull();
    expect(mergeAmounts({ quantity: 500, unit: "g" }, { quantity: 2, unit: null })).toBeNull();
    expect(mergeAmounts({ quantity: 500, unit: "g" }, { quantity: 1, unit: "ml" })).toBeNull();
  });
});
