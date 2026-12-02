import { describe, expect, it } from "vitest";
import { isPantryItem, parseIngredient, parseServings, scaleQuantity } from "../src/index.js";

describe("parseIngredient (echte Zeilen von Emmi kocht einfach)", () => {
  it.each([
    ["1 Liter Gemüsebrühe", { name: "Gemüsebrühe", quantity: 1000, unit: "ml", note: null }],
    ["200 g Kartoffeln (mehligkochend)", { name: "Kartoffeln", quantity: 200, unit: "g", note: "mehligkochend" }],
    ["1 Msp schwarzer Pfeffer aus der Mühle", { name: "schwarzer Pfeffer", quantity: 1, unit: "Msp.", note: null }],
    ["schwarzer Pfeffer aus der Mühle", { name: "schwarzer Pfeffer", quantity: null, unit: null, note: null }],
    ["400 g stückige Tomaten aus der Dose", { name: "stückige Tomaten", quantity: 400, unit: "g", note: null }],
    ["50 g Butterschmalz oder Pflanzenöl", { name: "Butterschmalz", quantity: 50, unit: "g", note: "oder Pflanzenöl" }],
    ["1 TL Salz sowie Salz aus der Mühle", { name: "Salz", quantity: 1, unit: "TL", note: null }],
    ["1 Ei, Größe M", { name: "Ei", quantity: 1, unit: null, note: "Größe M" }],
    ["1 Ei (Größe M)", { name: "Ei", quantity: 1, unit: null, note: "Größe M" }],
    ["300 g Weizenmehl, Type 405 (alternativ Dinkelmehl Type 630)", {
      name: "Weizenmehl", quantity: 300, unit: "g", note: "Type 405; alternativ Dinkelmehl Type 630",
    }],
    ["1,5 kg säuerliche, backstabile Äpfel (z. B. Boskoop oder Jonagold)", {
      name: "Äpfel", quantity: 1500, unit: "g", note: "säuerliche, backstabile; z. B. Boskoop oder Jonagold",
    }],
    ["3-4 TL Saft von 1 Bio-Zitrone", { name: "Bio-Zitrone", quantity: 1, unit: null, note: "Saft von 1 Bio-Zitrone" }],
    ["2 TL abgeriebene Schale von 1 Bio-Zitrone", {
      name: "Bio-Zitrone", quantity: 1, unit: null, note: "abgeriebene Schale von 1 Bio-Zitrone",
    }],
    ["380 g Büffelmozzarella (200 g Abtropfgewicht) (alternativ Kuhmilch-Mozzarella)", {
      name: "Büffelmozzarella", quantity: 380, unit: "g", note: "200 g Abtropfgewicht; alternativ Kuhmilch-Mozzarella",
    }],
    ["2 rote Zwiebeln", { name: "rote Zwiebeln", quantity: 2, unit: null, note: null }],
    ["3 EL Honig; Menge geteilt 2+1", { name: "Honig", quantity: 3, unit: "EL", note: "Menge geteilt 2+1" }],
    ["750 g Tortellini aus dem Kühlregal (Füllung nach Belieben)", {
      name: "Tortellini", quantity: 750, unit: "g", note: "Füllung nach Belieben",
    }],
    ["1 Bund Frühlingszwiebeln (ungeputzt ca. 250 g; geputzt ca. 125 g)", {
      name: "Frühlingszwiebeln", quantity: 1, unit: "Bund", note: "ungeputzt ca. 250 g; geputzt ca. 125 g",
    }],
    ["1/8 TL Paprikapulver pro Schnitzel", { name: "Paprikapulver", quantity: 0.125, unit: "TL", note: null }],
    ["▢ 1 Knoblauchzehe", { name: "Knoblauchzehe", quantity: 1, unit: null, note: null }],
  ])("%s", (raw, expected) => {
    expect(parseIngredient(raw)).toEqual(expected);
  });
});

describe("isPantryItem", () => {
  it.each([
    ["Salz", "TL", true], ["schwarzer Pfeffer", "Msp.", true], ["Zucker", "g", true], ["Olivenöl", "EL", true],
    ["italienische Kräuter", "TL", true], ["Paprikapulver", null, true],
    ["Eiswasser", null, true], ["kaltes Leitungswasser", "ml", true], ["Mineralwasser", null, false],
    ["Rosenkohl", "g", false], ["Sahne", "g", false], ["Parmesan", "g", false], ["Tomatenmark", "EL", false],
  ] as const)("%s (%s) -> %s", (name, unit, expected) => {
    expect(isPantryItem(name, unit)).toBe(expected);
  });
});

describe("parseServings", () => {
  it.each([
    ["4", 4], [["4", "4 Personen"], 4], [12, 12], ["für 2-3 Personen", 2], ["ein Blech", null], [null, null],
  ] as const)("%j -> %s", (input, expected) => {
    expect(parseServings(input)).toBe(expected);
  });
});

describe("scaleQuantity", () => {
  it("rundet Gewichte alltagstauglich", () => {
    expect(scaleQuantity(750, "g", 0.5)).toBe(375);
    expect(scaleQuantity(400, "g", 1 / 3)).toBe(135);
    expect(scaleQuantity(30, "g", 1 / 3)).toBe(10);
    expect(scaleQuantity(5, "ml", 0.5)).toBe(2.5);
  });
  it("rundet Stück und Löffel auf Viertel auf", () => {
    expect(scaleQuantity(1, null, 0.5)).toBe(0.5);
    expect(scaleQuantity(1, null, 0.75)).toBe(0.75);
    expect(scaleQuantity(1, null, 1 / 3)).toBe(0.5);
    expect(scaleQuantity(3, "EL", 1 / 3)).toBe(1);
    expect(scaleQuantity(1, "Prise", 0.1)).toBe(0.25);
  });
  it("lässt Mengen ohne Angabe und Faktor 1 unverändert", () => {
    expect(scaleQuantity(null, null, 2)).toBeNull();
    expect(scaleQuantity(123, "g", 1)).toBe(123);
  });
});
