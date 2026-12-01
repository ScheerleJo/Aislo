/**
 * Einheiten. Gewichte und Volumen werden intern in Basiseinheiten (g, ml)
 * gespeichert, damit sich "500 g" und "1 kg" zusammenrechnen lassen.
 * Stückzahlen haben die Einheit null ("2 Zwiebeln").
 */

export type BaseUnit = "g" | "ml";

interface UnitDef {
  /** Gespeicherter Schlüssel. */
  key: string;
  singular: string;
  plural: string;
  aliases: string[];
  /** Für g/ml: Umrechnung in die Basiseinheit. */
  base?: BaseUnit;
  factor?: number;
}

const u = (singular: string, plural: string, aliases: string[]): UnitDef => ({
  key: singular,
  singular,
  plural,
  aliases,
});

const UNIT_DEFS: UnitDef[] = [
  { key: "g", singular: "g", plural: "g", aliases: ["g", "gr", "gramm"], base: "g", factor: 1 },
  { key: "kg", singular: "kg", plural: "kg", aliases: ["kg", "kilo", "kilogramm"], base: "g", factor: 1000 },
  { key: "ml", singular: "ml", plural: "ml", aliases: ["ml", "milliliter"], base: "ml", factor: 1 },
  { key: "cl", singular: "cl", plural: "cl", aliases: ["cl"], base: "ml", factor: 10 },
  { key: "dl", singular: "dl", plural: "dl", aliases: ["dl"], base: "ml", factor: 100 },
  { key: "l", singular: "l", plural: "l", aliases: ["l", "liter", "ltr"], base: "ml", factor: 1000 },
  u("Packung", "Packungen", ["pck", "pkg", "pack", "packs", "packung", "packungen", "päckchen", "pk"]),
  u("Bund", "Bund", ["bund", "bd", "bunde"]),
  u("Dose", "Dosen", ["dose", "dosen", "ds"]),
  u("Glas", "Gläser", ["glas", "gläser", "gl"]),
  u("Flasche", "Flaschen", ["flasche", "flaschen", "fl"]),
  u("Becher", "Becher", ["becher", "bch"]),
  u("Tüte", "Tüten", ["tüte", "tüten"]),
  u("Beutel", "Beutel", ["beutel", "btl"]),
  u("Netz", "Netze", ["netz", "netze"]),
  u("Schale", "Schalen", ["schale", "schalen"]),
  u("Kasten", "Kästen", ["kasten", "kästen", "kiste", "kisten"]),
  u("Rolle", "Rollen", ["rolle", "rollen"]),
  u("Tafel", "Tafeln", ["tafel", "tafeln"]),
  u("Würfel", "Würfel", ["würfel"]),
  u("Kopf", "Köpfe", ["kopf", "köpfe"]),
  u("Knolle", "Knollen", ["knolle", "knollen"]),
  u("Stange", "Stangen", ["stange", "stangen"]),
  u("Zehe", "Zehen", ["zehe", "zehen"]),
  u("Scheibe", "Scheiben", ["scheibe", "scheiben"]),
  u("Zweig", "Zweige", ["zweig", "zweige"]),
  u("Stängel", "Stängel", ["stängel", "stiel", "stiele"]),
  u("Blatt", "Blätter", ["blatt", "blätter"]),
  u("Handvoll", "Handvoll", ["handvoll"]),
  u("EL", "EL", ["el", "essl", "esslöffel"]),
  u("TL", "TL", ["tl", "teel", "teelöffel"]),
  u("Prise", "Prisen", ["prise", "prisen"]),
  u("Msp.", "Msp.", ["msp", "messerspitze"]),
];

/** Aliase, die eine Stückzahl meinen (Einheit null). */
const COUNT_ALIASES = new Set(["stk", "stück", "st", "stck", "x", "mal"]);

const BY_ALIAS = new Map<string, UnitDef>();
for (const def of UNIT_DEFS) for (const a of def.aliases) BY_ALIAS.set(a, def);
const BY_KEY = new Map(UNIT_DEFS.map((d) => [d.key, d]));

export type UnitMatch =
  | { kind: "count" }
  | { kind: "unit"; key: string; factor: number };

/** Erkennt ein Einheiten-Wort ("kg", "Pck.", "Stück"). Groß-/Kleinschreibung egal. */
export function matchUnit(token: string): UnitMatch | null {
  const t = token.toLowerCase().replace(/\.$/, "");
  if (COUNT_ALIASES.has(t)) return { kind: "count" };
  const def = BY_ALIAS.get(t);
  if (!def) return null;
  // Gewichte/Volumen werden auf g bzw. ml umgerechnet.
  if (def.base) return { kind: "unit", key: def.base, factor: def.factor ?? 1 };
  return { kind: "unit", key: def.key, factor: 1 };
}

export function isKnownUnit(key: string): boolean {
  return BY_KEY.has(key);
}

const nf = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2 });

export function formatNumber(n: number): string {
  return nf.format(n);
}

const GLYPHS: [number, string][] = [
  [0.125, "⅛"], [0.25, "¼"], [1 / 3, "⅓"], [0.5, "½"], [2 / 3, "⅔"], [0.75, "¾"],
];

/** Für Stück und Packungen: 0,5 -> "½", 1,5 -> "1½". */
function formatCount(n: number): string {
  const whole = Math.floor(n);
  // Toleranz, weil gespeicherte Werte auf 3 Stellen gerundet sind (⅓ = 0,333).
  const glyph = GLYPHS.find(([v]) => Math.abs(n - whole - v) < 0.002)?.[1];
  if (glyph) return whole === 0 ? glyph : `${whole}${glyph}`;
  return formatNumber(n);
}

/**
 * Formatiert Menge + Einheit: (1500, "g") -> "1,5 kg", (2, "Dose") -> "2 Dosen",
 * (3, null) -> "3". Ohne Menge leer.
 */
export function formatQuantity(quantity: number | null, unit: string | null): string {
  if (quantity === null) return "";
  if (unit === "g" && quantity >= 1000) return `${formatNumber(quantity / 1000)} kg`;
  if (unit === "ml" && quantity >= 1000) return `${formatNumber(quantity / 1000)} l`;
  if (unit === "g" || unit === "ml") return `${formatNumber(quantity)} ${unit}`;
  if (unit === null) return formatCount(quantity);
  const def = BY_KEY.get(unit);
  const label = def ? (quantity > 1 ? def.plural : def.singular) : unit;
  return `${formatCount(quantity)} ${label}`;
}
