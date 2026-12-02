import { z } from "zod";
import { guessCategory, normalizeName, type CategoryId } from "./categories.js";
import { parseItemText, parseNumber, type ParsedItem } from "./parse.js";

function splitOutsideParens(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of text) {
    if (ch === "(") depth++;
    if (ch === ")") depth = Math.max(0, depth - 1);
    if (ch === separator && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  parts.push(current.trim());
  return parts;
}

/**
 * Bereitet eine Zutatenzeile aus einem Rezept für die Einkaufsliste auf.
 *   "300 g Weizenmehl, Type 405 (alternativ Dinkelmehl)" -> 300 g Weizenmehl
 *   "50 g Butterschmalz oder Pflanzenöl"                  -> 50 g Butterschmalz, Notiz "oder Pflanzenöl"
 *   "1 Msp schwarzer Pfeffer aus der Mühle"               -> 1 Msp. schwarzer Pfeffer
 *   "3-4 TL Saft von 1 Bio-Zitrone"                       -> 1 Bio-Zitrone
 */
export function parseIngredient(raw: string): ParsedItem {
  const text = raw.replace(/[▢☐]/g, "").replace(/\s+/g, " ").trim();
  // "Honig; Menge geteilt 2+1": alles nach einem Semikolon (außerhalb von Klammern) ist Hinweis.
  const [main, ...rest] = splitOutsideParens(text, ";");
  const parsed = parseItemText(main!);
  const notes: string[] = [];
  let name = parsed.name;
  let quantity = parsed.quantity;
  let unit = parsed.unit;

  // "Saft von 1 Zitrone", "abgeriebene Schale von 1 Bio-Orange": eingekauft wird die Frucht.
  const fruit = name.match(/^(?:.*\s)?(?:saft|schale|abrieb|zesten)\s+(?:von|einer|eine[rs]?)\s+(?:(\S+)\s+)?(.+)$/i);
  if (fruit) {
    const count = fruit[1] ? parseNumber(fruit[1]) : 1;
    notes.push(name);
    name = fruit[2]!.trim();
    quantity = count ?? 1;
    unit = null;
  }

  // Komma nach einem Substantiv trennt die Beschreibung ab ("Weizenmehl, Type 405").
  // Komma nach einem Adjektiv gehört zum Namen ("säuerliche, backstabile Äpfel").
  const comma = name.indexOf(", ");
  if (comma > 0) {
    const before = name.slice(0, comma);
    const lastWord = before.split(" ").at(-1) ?? before;
    if (/^[A-ZÄÖÜ0-9]/.test(lastWord)) {
      notes.push(name.slice(comma + 2));
      name = before;
    } else {
      name = name.replace(/, /g, " ");
    }
  }
  // Alternativen: die erste nehmen, den Rest als Notiz.
  const alt = name.match(/^(.+?)\s+(oder|bzw\.?|alternativ)\s+(.+)$/i);
  if (alt) {
    notes.push(`${alt[2]} ${alt[3]}`);
    name = alt[1]!;
  }
  name = name
    .replace(/\s+(aus (der|dem) [\wäöüß/-]+|nach (belieben|geschmack|wahl)|zum (bestreuen|servieren|braten|garnieren))$/i, "")
    .replace(/\s+(sowie|pro|je)\s+.*$/i, "")
    .trim();
  // Mehrere vorangestellte Adjektive sind Beschreibung, kein Teil des Produkts:
  // "säuerliche backstabile Äpfel" -> "Äpfel"; "rote Zwiebeln" bleibt.
  const adjectives = name.match(/^((?:[a-zäöüß][\wäöüß-]*\s+){2,})([A-ZÄÖÜ].*)$/);
  if (adjectives) {
    notes.push(adjectives[1]!.trim().split(/\s+/).join(", "));
    name = adjectives[2]!;
  }
  if (parsed.note) notes.push(parsed.note);
  notes.push(...rest.filter(Boolean));

  return {
    name: name || parsed.name,
    quantity,
    unit,
    note: notes.length > 0 ? notes.join("; ") : null,
  };
}

const PANTRY = new Set(
  ["salz", "pfeffer", "zucker", "wasser", "öl", "olivenöl", "rapsöl", "sonnenblumenöl", "speiseöl", "pflanzenöl", "essig"]
);
const PANTRY_UNITS = new Set(["TL", "EL", "Msp.", "Prise"]);

/**
 * Vorräte, die man meist im Haus hat. Beim Import abgewählt, lassen sich
 * aber einzeln anhaken.
 */
export function isPantryItem(name: string, unit: string | null, category: CategoryId = guessCategory(name, unit)): boolean {
  const n = normalizeName(name);
  const last = n.split(" ").at(-1) ?? n;
  if (PANTRY.has(n) || PANTRY.has(last)) return true;
  // Wasser aus der Leitung kauft man nicht; Mineralwasser schon.
  if (/^(leitungs|koch|eis)?wasser$/.test(last)) return true;
  if (/(pfeffer|salz)$/.test(last)) return true;
  // Gewürze in Löffelmengen ("1 TL Paprikapulver") hat man fast immer da.
  return category === "gewuerze" && (unit === null || PANTRY_UNITS.has(unit));
}

/** Liest die Portionenzahl aus "4", "4 Personen", ["4", "4 Personen"], 12. */
export function parseServings(value: unknown): number | null {
  const first = Array.isArray(value) ? value[0] : value;
  if (typeof first === "number") return first > 0 ? Math.round(first) : null;
  if (typeof first !== "string") return null;
  const match = first.match(/\d+(?:[.,]\d+)?/);
  if (!match) return null;
  const n = Math.round(Number(match[0].replace(",", ".")));
  return n > 0 && n < 1000 ? n : null;
}

/** Rechnet eine Menge auf eine andere Portionenzahl um und rundet alltagstauglich. */
export function scaleQuantity(quantity: number | null, unit: string | null, factor: number): number | null {
  if (quantity === null || factor === 1) return quantity;
  const scaled = quantity * factor;
  if (unit === "g" || unit === "ml") {
    if (scaled >= 100) return Math.round(scaled / 5) * 5;
    if (scaled >= 10) return Math.round(scaled);
    return Math.round(scaled * 10) / 10;
  }
  // Stück, Packungen, Löffel: auf Viertel aufrunden (lieber etwas mehr kaufen).
  return Math.max(0.25, Math.ceil(scaled * 4 - 1e-9) / 4);
}

export interface RecipeIngredientDto {
  id: string;
  position: number;
  raw: string;
  name: string;
  quantity: number | null;
  unit: string | null;
  note: string | null;
  categoryId: CategoryId;
  pantry: boolean;
}

export interface RecipeSummaryDto {
  id: string;
  title: string;
  imageUrl: string | null;
  sourceUrl: string | null;
  servings: number | null;
  tags: string[];
  saved: boolean;
  ingredientCount: number;
  /** true, wenn Zutaten dieses Rezepts gerade auf der Liste stehen. */
  onList: boolean;
  createdAt: string;
}

export interface RecipeDto extends RecipeSummaryDto {
  ingredients: RecipeIngredientDto[];
  /** Bei Foto-Rezepten: der erkannte Originaltext. */
  sourceText: string | null;
}

/** Vorschau eines Imports, noch nicht gespeichert. */
export interface RecipePreviewDto {
  title: string;
  imageUrl: string | null;
  sourceUrl: string;
  servings: number | null;
  ingredients: Omit<RecipeIngredientDto, "id">[];
  /** Bereits gespeichertes Rezept mit derselben URL. */
  existingId: string | null;
}

export const previewRecipeRequestSchema = z.object({
  url: z
    .string()
    .trim()
    .pipe(z.url({ protocol: /^https?$/, error: "Bitte einen Link einfügen, der mit http:// oder https:// beginnt." })),
});

const servingsSchema = z.number().int().min(1).max(100);
const tagSchema = z.string().trim().min(1).max(30);

export const createRecipeRequestSchema = z.object({
  title: z.string().trim().min(1, { error: "Bitte einen Titel eingeben." }).max(200),
  sourceUrl: z.url({ protocol: /^https?$/ }).nullable().default(null),
  imageUrl: z.url({ protocol: /^https?$/ }).nullable().default(null),
  servings: servingsSchema.nullable().default(null),
  /** Zutaten als Rohtext, eine pro Zeile; der Server zerlegt sie. */
  ingredients: z
    .array(z.string().trim().min(1).max(300))
    .min(1, { error: "Mindestens eine Zutat angeben." })
    .max(100),
  tags: z.array(tagSchema).max(10).default([]),
  /** Foto aus dem Text-Import; wird als Rezeptbild verwendet. */
  uploadId: z.uuid().nullable().default(null),
  /** false = nur einmal zur Liste, nicht in der Sammlung zeigen. */
  saved: z.boolean().default(true),
  addToList: z
    .object({
      servings: servingsSchema.nullable().default(null),
      /** Positionen der gewählten Zutaten. */
      positions: z.array(z.number().int().min(0)).min(1),
    })
    .optional(),
});
export type CreateRecipeRequest = z.input<typeof createRecipeRequestSchema>;

export const updateRecipeRequestSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    tags: z.array(tagSchema).max(10),
    saved: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { error: "Keine Änderung angegeben." });

export const addRecipeToListRequestSchema = z.object({
  servings: servingsSchema.nullable().default(null),
  /** Zutaten-IDs; fehlt die Liste, alle außer Vorräten. */
  ingredientIds: z.array(z.uuid()).min(1).optional(),
});
export type AddRecipeToListRequest = z.input<typeof addRecipeToListRequestSchema>;

export interface AddRecipeToListResponse {
  added: number;
  merged: number;
}
