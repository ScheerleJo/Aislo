import { spawn } from "node:child_process";
import type { OcrLine } from "@aislo/shared";

interface Word {
  block: number;
  line: string;
  left: number;
  top: number;
  width: number;
  height: number;
  conf: number;
  text: string;
}

/** Liest die TSV-Ausgabe von Tesseract (eine Zeile pro erkanntem Wort). */
export function parseTsv(tsv: string): Word[] {
  const words: Word[] = [];
  for (const row of tsv.split("\n").slice(1)) {
    const c = row.split("\t");
    if (c.length < 12 || c[0] !== "5") continue; // Level 5 = Wort
    const text = c[11]!.trim();
    if (!text) continue;
    words.push({
      block: Number(c[2]),
      line: `${c[2]}-${c[3]}-${c[4]}`,
      left: Number(c[6]),
      top: Number(c[7]),
      width: Number(c[8]),
      height: Number(c[9]),
      conf: Number(c[10]),
      text,
    });
  }
  return words;
}

interface Segment {
  words: Word[];
  left: number;
  top: number;
  bottom: number;
  height: number;
}

/**
 * Setzt Wörter zu Zeilen zusammen und trennt mehrspaltige Layouts:
 * Tesseract liefert bei Kochbüchern oft "Zutat  1. Zubereitungsschritt"
 * als eine Zeile. Eine große Lücke zwischen zwei Wörtern trennt die
 * Zeile; die Teile werden über ihre x-Position Spalten zugeordnet und
 * Spalte für Spalte von oben nach unten gelesen.
 */
export function wordsToLines(words: Word[], imageWidth: number): OcrLine[] {
  const byLine = new Map<string, Word[]>();
  for (const w of words) {
    const list = byLine.get(w.line) ?? [];
    list.push(w);
    byLine.set(w.line, list);
  }

  const segments: Segment[] = [];
  for (const lineWords of byLine.values()) {
    lineWords.sort((a, b) => a.left - b.left);
    const charWidth =
      lineWords.reduce((s, w) => s + w.width / Math.max(1, w.text.length), 0) / lineWords.length;
    const gapLimit = Math.max(charWidth * 4, imageWidth * 0.03);
    let current: Word[] = [];
    for (const w of lineWords) {
      const prev = current.at(-1);
      if (prev && w.left - (prev.left + prev.width) > gapLimit) {
        segments.push(toSegment(current));
        current = [];
      }
      current.push(w);
    }
    if (current.length) segments.push(toSegment(current));
  }

  // Spalten: Segmente, deren linke Kante deutlich rechts von der Seitenmitte
  // der linken Inhalte liegt, bilden eine weitere Spalte.
  const columnGap = imageWidth * 0.12;
  const starts = [...new Set(segments.map((s) => s.left))].sort((a, b) => a - b);
  const columns: number[] = [];
  for (const x of starts) {
    if (columns.length === 0 || x - columns.at(-1)! > columnGap) columns.push(x);
  }
  const columnOf = (s: Segment) => {
    let idx = 0;
    columns.forEach((x, i) => {
      if (s.left >= x - columnGap / 2) idx = i;
    });
    return idx;
  };

  // Nur trennen, wenn eine Spalte wirklich neben einer anderen steht
  // (gleiche Höhe); sonst normaler Lesefluss von oben nach unten.
  const multiColumn = segments.some(
    (a) => segments.some((b) => a !== b && Math.abs(a.top - b.top) < 15 && columnOf(a) !== columnOf(b)),
  );
  segments.sort((a, b) =>
    multiColumn && columnOf(a) !== columnOf(b)
      ? columnOf(a) - columnOf(b) || a.top - b.top
      : a.top - b.top || a.left - b.left,
  );

  return segments.map((s, i) => {
    const prev = segments[i - 1];
    const sameColumn = prev && (!multiColumn || columnOf(prev) === columnOf(s));
    // Wörter aus reinen Sonderzeichen ("·", "°") ziehen die Sicherheit nicht herunter.
    const scored = s.words.filter((w) => /[\p{L}\p{N}]/u.test(w.text));
    return {
      text: s.words.map((w) => w.text).join(" "),
      confidence: Math.round(Math.min(...(scored.length ? scored : s.words).map((w) => w.conf))),
      gapBefore: sameColumn ? Math.max(0, (s.top - prev.bottom) / Math.max(1, s.height)) : null,
    };
  });
}

function toSegment(words: Word[]): Segment {
  const top = Math.min(...words.map((w) => w.top));
  const bottom = Math.max(...words.map((w) => w.top + w.height));
  const height = words.reduce((s, w) => s + w.height, 0) / words.length;
  return { words, left: words[0]!.left, top, bottom, height };
}

export async function runTesseract(
  image: Buffer,
  imageWidth: number,
  { lang = "deu", binary = "tesseract", timeoutMs = 60_000 } = {},
): Promise<{ lines: OcrLine[]; text: string }> {
  const tsv = await new Promise<string>((resolve, reject) => {
    const child = spawn(binary, ["stdin", "stdout", "-l", lang, "--psm", "3", "tsv"], {
      stdio: ["pipe", "pipe", "pipe"],
      // Ein Thread pro Erkennung: einzeln sogar etwas schneller, und mehrere
      // gleichzeitige Uploads blockieren sich nicht gegenseitig (mit den
      // OpenMP-Standardthreads dauerten 4 parallele Fotos über 5 Minuten).
      env: { ...process.env, OMP_THREAD_LIMIT: "1" },
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.stdout.on("data", (d: Buffer) => out.push(d));
    child.stderr.on("data", (d: Buffer) => err.push(d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(Buffer.concat(out).toString("utf8"));
      else reject(new Error(`tesseract exit ${code}: ${Buffer.concat(err).toString("utf8").slice(0, 300)}`));
    });
    child.stdin.end(image);
  });
  const lines = wordsToLines(parseTsv(tsv), imageWidth);
  return { lines, text: lines.map((l) => l.text).join("\n") };
}
