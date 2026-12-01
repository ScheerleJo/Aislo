import { describe, expect, it } from "vitest";
import { DICTIONARY_SIZE, displayName, guessCategory, productKey } from "../src/index.js";

describe("guessCategory", () => {
  it.each([
    ["Milch", "kuehlregal"], ["Hackfleisch", "fleisch-fisch"], ["Zwiebeln", "obst-gemuese"],
    ["Äpfel", "obst-gemuese"], ["Eier", "kuehlregal"], ["Gouda", "kaese"], ["Spaghetti", "nudeln-reis"],
    ["Toilettenpapier", "drogerie"], ["Klopapier", "drogerie"], ["Mineralwasser", "getraenke"],
    ["passierte Tomaten", "konserven"], ["Backpulver", "backen"], ["Olivenöl", "gewuerze"],
    ["Haferflocken", "nudeln-reis"], ["Marmelade", "fruehstueck"], ["Gummibärchen", "snacks"],
    ["Fischstäbchen", "tiefkuehl"], ["Toast", "brot"],
    // Varianten
    ["Bio Eier", "kuehlregal"], ["rote Paprika", "obst-gemuese"], ["Vollkornnudeln", "nudeln-reis"],
    ["Bio-Vollmilch", "kuehlregal"], ["Rinderhackfleisch", "fleisch-fisch"], ["Möhren", "obst-gemuese"],
    ["Nuss-Nougat-Creme", "fruehstueck"], ["Zitronensaft", "gewuerze"], ["Handcreme", "drogerie"],
    ["Katzenstreu", "sonstiges"], ["Glühwein", "getraenke"],
  ])("%s -> %s", (name, category) => {
    expect(guessCategory(name)).toBe(category);
  });

  it("ordnet Gemüse in Dosen den Konserven zu", () => {
    expect(guessCategory("Tomaten", "Dose")).toBe("konserven");
    expect(guessCategory("Tomaten", "g")).toBe("obst-gemuese");
  });

  it("hat ca. 500 Einträge", () => {
    expect(DICTIONARY_SIZE).toBeGreaterThanOrEqual(450);
  });
});

describe("productKey", () => {
  it("fasst Singular, Plural, Schreibweise und Synonyme zusammen", () => {
    expect(productKey("Zwiebeln")).toBe(productKey("zwiebel"));
    expect(productKey("Möhren")).toBe(productKey("Karotte"));
    expect(productKey("Ei")).toBe(productKey("Eier"));
    expect(productKey("Äpfel")).toBe(productKey("Apfel"));
  });
  it("trennt unbekannte und abgewandelte Produkte", () => {
    expect(productKey("Bio Eier")).not.toBe(productKey("Eier"));
    expect(productKey("Katzenstreu")).toBe("katzenstreu");
  });
  it("trennt Konserven von frischer Ware", () => {
    expect(productKey("Tomaten", "Dose")).not.toBe(productKey("Tomaten"));
  });
});

describe("displayName", () => {
  it("passt Singular/Plural an und behält die Schreibweise", () => {
    expect(displayName("Zwiebeln", 1, null)).toBe("Zwiebel");
    expect(displayName("Zwiebel", 3, null)).toBe("Zwiebeln");
    expect(displayName("Zwiebel", null, null)).toBe("Zwiebel");
    expect(displayName("Brot", null, null)).toBe("Brot");
    expect(displayName("Tomate", 500, "g")).toBe("Tomaten");
    expect(displayName("Möhre", 2, null)).toBe("Möhren");
    expect(displayName("rote Zwiebel", 2, null)).toBe("rote Zwiebeln");
    expect(displayName("Milch", 2, null)).toBe("Milch");
    expect(displayName("Katzenstreu", 2, null)).toBe("Katzenstreu");
  });
});
