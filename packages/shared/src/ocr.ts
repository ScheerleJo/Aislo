import { z } from "zod";
import { parseServings } from "./recipe.js";

/** Eine erkannte Textzeile; confidence 0–100 (Tesseract) oder null (KI). */
export interface OcrLine {
  text: string;
  confidence: number | null;
  /**
   * Leerraum zur vorherigen Zeile derselben Spalte, in Zeilenhöhen;
   * null = die Zeile beginnt eine neue Spalte; fehlt = keine Positionsangaben (KI).
   */
  gapBefore?: number | null;
}

/** Ab so viel Leerraum (in Zeilenhöhen) endet ein Zutatenblock. */
const BLOCK_BREAK = 2.5;

export type OcrKind = "recipe" | "list";

export interface OcrAnalysis {
  kind: OcrKind;
  title: string | null;
  servings: number | null;
  /** Zutaten (Rezept) bzw. Einträge (Einkaufszettel), eine pro Zeile. */
  lines: { text: string; uncertain: boolean }[];
}

export interface OcrResultDto {
  uploadId: string;
  imageUrl: string;
  engine: "tesseract" | "claude";
  text: string;
  analysis: OcrAnalysis;
}

export const UNCERTAIN_BELOW = 75;

const INGREDIENTS_HEADING = /^\s*(zutaten|einkaufsliste|du brauchst|ihr braucht|das brauchst du|für den teig|für die (sauce|soße|füllung|creme))\b.*:?\s*$/i;
const STEPS_HEADING = /^\s*(zubereitung|so geht'?s|so wird'?s gemacht|anleitung|schritt\s*1|arbeitsschritte|und so geht'?s)\b/i;
const SERVINGS = /(?:für|ergibt|reicht für)?\s*(\d+)\s*(personen|portionen|stück|stücke|pers\.)/i;
const BULLET = /^[\s•·▪●◦○■□☐▢✓✔*\-–—>»«°.,]+/;
const EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu;
const QUANTITY_START = /^(ca\.?\s*)?(\d|½|¼|¾|⅓|⅛|eine?\s|einige|etwas|1\/)/i;

function clean(line: string): string {
  return (
    line
      .replace(EMOJI, " ")
      .replace(BULLET, "")
      .replace(/[®©™]/g, "")
      // Kurzer Zeichensalat am Anfang/Ende (Profilbild, Icons, Emojis):
      // "u) kochfreude_daheim", "Schnelle Tomaten-Pasta &"
      .replace(/^(?:(?=\S{0,2}[^\p{L}\p{N}\s])\S{1,3}\s+)+(?=\S{4,})/u, "")
      .replace(/(?<=\S{4,})(?:\s+(?=\S{0,2}[^\p{L}\p{N}\s()])\S{1,3})+$/u, "")
      // Emojis vor Zutaten werden oft als kurzer Zeichensalat gelesen ("D» 400 g …").
      .replace(/^(?:(?!\d+\s)[^\s]{1,3}\s+)+(?=\d)/, "")
      // Typischer OCR-Fehler: "1,2 l" wird als "1,21" gelesen (l sieht aus wie 1).
      .replace(/^(\d+,\d)1(?=\s+[A-ZÄÖÜ])/, "$1 l")
      // "g" wird bei kleiner Schrift als "9" gelesen: "50 9 Parmesan" -> "50 g Parmesan"
      .replace(/^(\d+(?:[.,]\d+)?)\s+9\s+(?=[A-ZÄÖÜ])/, "$1 g ")
      // "2EL Essig" -> "2 EL Essig"
      .replace(/^(\d+(?:[.,]\d+)?)(EL|TL|g|kg|ml|l|Pck\.?)(?=\s)/, "$1 $2")
      // "6Eier" -> "6 Eier"
      .replace(/^(\d+)(?=[A-ZÄÖÜ][a-zäöüß])/, "$1 ")
      // Benutzernamen aus Social-Media-Screenshots ("kochfreude_daheim Schnelle Pasta")
      .replace(/^@?[a-z0-9]+(?:[._][a-z0-9]+)+(?:\s+|$)/, "")
      .replace(/\s+/g, " ")
      .trim()
  );
}

function isNoise(line: string): boolean {
  const letters = line.match(/\p{L}/gu)?.length ?? 0;
  // Fast nur Sonderzeichen oder einzelne Buchstaben: OCR-Rauschen.
  return letters < 2 || letters / line.length < 0.4;
}

/**
 * Rezeptzeilen, die beim Fotografieren umgebrochen wurden, wieder
 * zusammensetzen: Eine Zeile, die klein und ohne Menge beginnt, gehört
 * zur vorherigen ("200 g Kartoffeln," / "mehligkochend").
 */
function joinWrapped(lines: OcrLine[]): OcrLine[] {
  const out: OcrLine[] = [];
  for (const line of lines) {
    const prev = out.at(-1);
    if (prev && /^[a-zäöü(]/.test(line.text) && !QUANTITY_START.test(line.text)) {
      prev.text = `${prev.text} ${line.text}`;
      prev.confidence = minConfidence(prev.confidence, line.confidence);
    } else {
      out.push({ ...line });
    }
  }
  return out;
}

function minConfidence(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return Math.min(a, b);
}

const toLine = (l: OcrLine) => ({
  text: l.text,
  uncertain: l.confidence !== null && l.confidence < UNCERTAIN_BELOW,
});

/**
 * Ordnet erkannten Text ein: Rezept (mit Titel, Portionen und Zutaten)
 * oder Einkaufszettel (jede Zeile ein Eintrag). Die Person kann die
 * Einordnung danach umschalten.
 */
export function analyzeOcr(input: OcrLine[]): OcrAnalysis {
  const lines = input
    .map((l) => ({ text: clean(l.text), confidence: l.confidence, gapBefore: l.gapBefore }))
    .filter((l) => l.text && !isNoise(l.text));

  const servingsLine = lines.find((l) => SERVINGS.test(l.text));
  const servings = servingsLine ? parseServings(servingsLine.text.match(SERVINGS)![1]!) : null;
  const ingredientsAt = lines.findIndex((l) => INGREDIENTS_HEADING.test(l.text));
  const stepsAt = lines.findIndex((l) => STEPS_HEADING.test(l.text));
  const longLines = lines.filter((l) => l.text.length > 60).length;

  const looksLikeRecipe =
    (ingredientsAt >= 0 && /zutaten|brauch|für (den|die)/i.test(lines[ingredientsAt]!.text)) ||
    stepsAt >= 0 ||
    (servings !== null && longLines > 0);

  if (!looksLikeRecipe) {
    // Kopfzeilen von Notiz-Apps und Zetteln: Datum, Uhrzeit, "Einkauf Samstag", "‹ Notizen".
    const header = /^(‹|<|\bnotizen\b|einkauf|einkaufsliste|liste\b|to ?do)|\b\d{1,2}:\d{2}\b|\b(januar|februar|märz|april|mai|juni|juli|august|september|oktober|november|dezember)\s+\d{4}\b/i;
    let start = 0;
    while (start < lines.length && start < 4 && header.test(lines[start]!.text)) start++;
    return { kind: "list", title: null, servings: null, lines: lines.slice(start).map(toLine) };
  }

  // Titel: erste sinnvolle Zeile vor den Zutaten, die keine Menge/Portion ist.
  const head = lines.slice(0, ingredientsAt >= 0 ? ingredientsAt : Math.max(1, stepsAt));
  const isTitle = (l: OcrLine) =>
    !SERVINGS.test(l.text) && !QUANTITY_START.test(l.text) && l.text.length >= 3 && l.text.length <= 80;
  const titleAt = head.findIndex(isTitle);
  const titleLine = titleAt >= 0 ? head[titleAt] : undefined;
  // Umgebrochene Titel ("Linsensuppe mit" / "Würstchen") wieder zusammensetzen.
  let title = titleLine?.text ?? null;
  const next = head[titleAt + 1];
  if (title && next && isTitle(next) && (next.gapBefore ?? 0) < 1 && /\b(mit|und|an|auf|in|vom|von|aus)$/i.test(title)) {
    title = `${title} ${next.text}`;
  }

  // Zutaten: zwischen "Zutaten" und "Zubereitung"; ohne Überschrift alle kurzen
  // Zeilen vor der Zubereitung, die mit einer Menge beginnen.
  let block: OcrLine[];
  if (ingredientsAt >= 0) {
    let end = stepsAt > ingredientsAt ? stepsAt : lines.length;
    // Großer Leerraum oder Spaltenwechsel nach den Zutaten: danach kommt
    // etwas anderes (Fußzeile, Tipp, die nächste Spalte).
    for (let i = ingredientsAt + 2; i < end; i++) {
      const gap = lines[i]!.gapBefore;
      if (gap === null || (gap !== undefined && gap > BLOCK_BREAK)) {
        end = i;
        break;
      }
    }
    block = lines
      .slice(ingredientsAt + 1, end)
      // Zwischenüberschriften ("Für die Sauce:") und Fließtext überspringen
      .filter((l) => !INGREDIENTS_HEADING.test(l.text) && !/:\s*$/.test(l.text) && l.text.length <= 90);
  } else {
    block = lines
      .slice(0, stepsAt >= 0 ? stepsAt : lines.length)
      .filter((l) => l !== titleLine && QUANTITY_START.test(l.text) && l.text.length <= 90);
  }
  // Rezept ohne Portionsangabe darf die Portionszeile nicht als Zutat führen.
  block = block.filter((l) => l !== servingsLine);

  return {
    kind: "recipe",
    title,
    servings,
    lines: joinWrapped(block).map(toLine),
  };
}

/** Schema für die optionale KI-Erkennung (strukturierte Ausgabe). */
export const aiOcrSchema = z.object({
  kind: z.enum(["recipe", "list"]),
  title: z.string().nullable(),
  servings: z.number().int().nullable(),
  /** Zutaten bzw. Einträge, je eine Zeile mit Menge, so wie sie dastehen. */
  lines: z.array(z.string()),
  /** Gesamter erkannter Text (für die Anzeige des Originals). */
  fullText: z.string(),
});
export type AiOcrResult = z.infer<typeof aiOcrSchema>;

export const bulkAddRequestSchema = z.object({
  texts: z.array(z.string().trim().min(1).max(200)).min(1).max(100),
});
