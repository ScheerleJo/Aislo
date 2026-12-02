import { matchUnit } from "./units.js";

export interface ParsedItem {
  name: string;
  /** In Basiseinheit (g/ml) oder Stückzahl; null = ohne Mengenangabe. */
  quantity: number | null;
  /** "g", "ml", eine andere Einheit wie "Dose", oder null für Stück. */
  unit: string | null;
  note: string | null;
}

const FRACTIONS: Record<string, number> = {
  "½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 0.125,
};

const NUM = String.raw`(?:\d+\s+\d+\/\d+|\d+\/\d+|\d+\s*[½¼¾⅓⅔⅛]|[½¼¾⅓⅔⅛]|\d+(?:[.,]\d+)?(?:\s*(?:[-–]|bis)\s*\d+(?:[.,]\d+)?)?)`;
const WORD = String.raw`[A-Za-zÄÖÜäöüß]+\.?`;

/** "1 1/2" -> 1.5, "1,5" -> 1.5, "2-3" -> 3 (lieber eins mehr), "½" -> 0.5. */
export function parseNumber(raw: string): number | null {
  const s = raw.trim().replace(/\s+/g, " ");
  const range = s.split(/\s*(?:[-–]|bis)\s*/);
  if (range.length === 2) return parseNumber(range[1]!);
  const mixed = s.match(/^(\d+) (\d+)\/(\d+)$/);
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const frac = s.match(/^(\d+)\/(\d+)$/);
  if (frac) return Number(frac[2]) === 0 ? null : Number(frac[1]) / Number(frac[2]);
  const withGlyph = s.match(/^(\d*)\s*([½¼¾⅓⅔⅛])$/);
  if (withGlyph) return Number(withGlyph[1] || 0) + FRACTIONS[withGlyph[2]!]!;
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function build(name: string, num: string | undefined, unitWord: string | undefined, note: string | null): ParsedItem | null {
  if (!num) return null;
  const value = parseNumber(num);
  if (value === null || value <= 0) return null;
  let unit: string | null = null;
  let quantity = value;
  if (unitWord) {
    const match = matchUnit(unitWord);
    if (!match) return null;
    if (match.kind === "unit") {
      unit = match.key;
      quantity = value * match.factor;
    }
  }
  const cleaned = name.trim();
  // Nur eine Einheit ohne Produkt ("500 g") ist kein Eintrag mit Menge.
  if (!cleaned || matchUnit(cleaned)) return null;
  return { name: cleaned, quantity: round(quantity), unit, note };
}

/**
 * Zerlegt eine Freitext-Zeile in Menge, Einheit und Produkt.
 *   "500g Hackfleisch"      -> 500 g, Hackfleisch
 *   "1,5 kg Kartoffeln"     -> 1500 g, Kartoffeln
 *   "2 Dosen Tomaten"       -> 2 Dose, Tomaten
 *   "Milch x2" / "2x Milch" -> 2, Milch
 *   "Hackfleisch 500 g"     -> 500 g, Hackfleisch
 *   "Eier (Bio)"            -> Eier, Notiz "Bio"
 */
export function parseItemText(input: string): ParsedItem {
  let text = input.trim().replace(/\s+/g, " ");
  // Alle Klammern werden zur Notiz ("(200 g Abtropfgewicht) (alternativ …)").
  const parens: string[] = [];
  // Verschachtelte Klammern von innen nach außen auflösen: "Piment ((Nelkenpfeffer))".
  for (let i = 0; i < 5 && /\([^()]*\)/.test(text); i++) {
    text = text.replace(/\s*\(([^()]*)\)\s*/g, (_m, inner: string) => {
      if (inner.trim()) parens.push(inner.trim());
      return " ";
    });
  }
  text = text.replace(/[()]/g, " ").trim();
  const note: string | null = parens.length > 0 ? parens.join("; ") : null;
  text = text.replace(/^ca\.?\s+/i, "");

  // Menge vorne: "2 x Milch", "500g Mehl", "2 Dosen Tomaten", "3 Eier"
  // Zahl und Name müssen durch ein Leerzeichen getrennt sein ("7up" bleibt ein Name).
  const lead = text.match(new RegExp(String.raw`^(${NUM})(?:\s*[x×])?\s+(?:(${WORD})\s+)?(.+)$`, "i"));
  if (lead) {
    const [, num, maybeUnit, rest] = lead;
    if (maybeUnit) {
      const withUnit = build(rest!, num, maybeUnit, note);
      if (withUnit) return withUnit;
      // Das Wort war keine Einheit, sondern gehört zum Namen ("3 rote Paprika").
      const asName = build(`${maybeUnit} ${rest}`, num, undefined, note);
      if (asName) return asName;
    } else {
      const plain = build(rest!, num, undefined, note);
      if (plain) return plain;
    }
  }
  // Menge direkt am Wort: "500g Mehl" mit Einheit ohne Leerzeichen
  const glued = text.match(new RegExp(String.raw`^(${NUM})(${WORD})\s+(.+)$`, "i"));
  if (glued) {
    const r = build(glued[3]!, glued[1], glued[2], note);
    if (r) return r;
  }
  // Menge hinten: "Hackfleisch 500 g", "Milch x2", "Milch 2x", "Eier 10"
  const trail = text.match(new RegExp(String.raw`^(.+?)\s+(?:[x×]\s*)?(${NUM})\s*(?:[x×]|(${WORD}))?$`, "i"));
  if (trail) {
    const r = build(trail[1]!, trail[2], trail[3], note);
    if (r) return r;
  }
  return { name: text || input.trim(), quantity: null, unit: null, note };
}

export interface Amount {
  quantity: number | null;
  unit: string | null;
}

/**
 * Rechnet zwei Mengen desselben Produkts zusammen. null, wenn sie nicht
 * zusammenpassen (z. B. "500 g" und "2 Dosen") – dann bleiben es zwei Einträge.
 *   Milch + Milch          -> 2
 *   2 Zwiebeln + Zwiebel   -> 3
 *   500 g + 1 kg (=1000 g) -> 1500 g
 *   Hackfleisch + 500 g    -> 500 g (ohne Menge heißt "etwas davon")
 */
export function mergeAmounts(a: Amount, b: Amount): Amount | null {
  if (a.unit === null && b.unit === null) {
    return { quantity: round((a.quantity ?? 1) + (b.quantity ?? 1)), unit: null };
  }
  if (a.unit === null && a.quantity === null) return b;
  if (b.unit === null && b.quantity === null) return a;
  if (a.unit === b.unit && a.quantity !== null && b.quantity !== null) {
    return { quantity: round(a.quantity + b.quantity), unit: a.unit };
  }
  return null;
}
