import { describe, expect, it } from "vitest";
import { analyzeOcr, type OcrLine } from "../src/index.js";

const lines = (...texts: (string | [string, number] | [string, number, number | null])[]): OcrLine[] =>
  texts.map((t) =>
    typeof t === "string"
      ? { text: t, confidence: 95, gapBefore: 0.5 }
      : { text: t[0], confidence: t[1], gapBefore: t.length > 2 ? t[2] : 0.5 },
  );

describe("analyzeOcr: Rezepte", () => {
  it("erkennt eine Kochbuchseite mit Zutaten- und Zubereitungsblock", () => {
    const result = analyzeOcr(
      lines(
        ["Linsensupp® mit", 57],
        "Würstchen",
        "Für 4 Personen ° 45 Minuten einfach",
        "ZUTATEN",
        "250 g braune Tellerlinsen",
        ["2 Zwiebeln", 68],
        "1,21 Gemüsebrühe",
        "Salz, Pfeffer",
        ["Seite 42 · Suppen & Eintöpfe", 50, null],
        ["ZUBEREITUNG", 97, null],
        "1. Die Linsen in einem Sieb abspülen und abtropfen lassen.",
      ),
    );
    expect(result).toEqual({
      kind: "recipe",
      title: "Linsensupp mit Würstchen",
      servings: 4,
      lines: [
        { text: "250 g braune Tellerlinsen", uncertain: false },
        { text: "2 Zwiebeln", uncertain: true },
        { text: "1,2 l Gemüsebrühe", uncertain: false },
        { text: "Salz, Pfeffer", uncertain: false },
      ],
    });
  });

  it("räumt Social-Media-Screenshots auf (Benutzername, Emoji-Reste)", () => {
    const result = analyzeOcr(
      lines(
        "u) kochfreude_daheim",
        ["v..0 >", 11],
        "kochfreude_daheim Schnelle Tomaten-Pasta &",
        "in 15 Minuten (für 2 Personen)",
        "Ihr braucht:",
        ["D» 400 g Kirschtomaten", 27],
        "🧄 2 Knoblauchzehen",
        ["v2 1 Handvoll Basilikum", 44],
        "s 3 EL Olivenöl",
        "2EL Rotweinessig",
        "50 9 Parmesan",
        "So geht's: Nudeln kochen. Tomaten halbieren und schmoren.",
        "#pasta #schnellerezepte",
      ),
    );
    expect(result.title).toBe("Schnelle Tomaten-Pasta");
    expect(result.servings).toBe(2);
    expect(result.lines.map((l) => l.text)).toEqual([
      "400 g Kirschtomaten",
      "2 Knoblauchzehen",
      "1 Handvoll Basilikum",
      "3 EL Olivenöl",
      "2 EL Rotweinessig",
      "50 g Parmesan",
    ]);
  });

  it("setzt umgebrochene Zutatenzeilen zusammen", () => {
    const result = analyzeOcr(lines("Zutaten", "200 g Kartoffeln,", "mehligkochend", "1 Zwiebel", "Zubereitung"));
    expect(result.lines.map((l) => l.text)).toEqual(["200 g Kartoffeln, mehligkochend", "1 Zwiebel"]);
  });

  it("findet Zutaten auch ohne Überschrift", () => {
    const result = analyzeOcr(
      lines("Omas Pfannkuchen", "für 4 Personen", "250 g Mehl", "3 Eier", "500 ml Milch", "So geht's: alles verrühren."),
    );
    expect(result).toMatchObject({ kind: "recipe", title: "Omas Pfannkuchen", servings: 4 });
    expect(result.lines.map((l) => l.text)).toEqual(["250 g Mehl", "3 Eier", "500 ml Milch"]);
  });

  it("bricht bei Zeilen ohne Positionsangabe (KI) nicht ab", () => {
    const result = analyzeOcr([
      { text: "Zutaten", confidence: null },
      { text: "1 Ei", confidence: null },
      { text: "2 EL Mehl", confidence: null },
      { text: "Zubereitung", confidence: null },
    ]);
    expect(result.lines).toHaveLength(2);
  });
});

describe("analyzeOcr: Einkaufszettel", () => {
  it("übernimmt jede Zeile und lässt Kopfzeilen weg", () => {
    const result = analyzeOcr(
      lines("< Notizen", "Einkauf Samstag", "29. November 2026 um 09:14", "° Milch", "° 2 Gurken", "« Brot", ". 6Eier", "« 500 g Hackfleisch"),
    );
    expect(result).toEqual({
      kind: "list",
      title: null,
      servings: null,
      lines: ["Milch", "2 Gurken", "Brot", "6 Eier", "500 g Hackfleisch"].map((text) => ({ text, uncertain: false })),
    });
  });

  it("verwirft OCR-Rauschen", () => {
    const result = analyzeOcr(lines("Milch", "~~ ,, ..", "| 1", "Käse", "Salz & Pfeffer"));
    expect(result.lines.map((l) => l.text)).toEqual(["Milch", "Käse", "Salz & Pfeffer"]);
  });
});
