import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { analyzeOcr, type OcrAnalysis, type OcrResultDto } from "@aislo/shared";
import { and, eq } from "drizzle-orm";
import type { FastifyBaseLogger } from "fastify";
import type { Config } from "../config.js";
import type { Db } from "../db/index.js";
import { recipes, uploads } from "../db/schema.js";
import { ApiError } from "../errors.js";
import { readWithClaude } from "./claude.js";
import { prepareImage } from "./image.js";
import { runTesseract } from "./tesseract.js";

export function uploadUrl(id: string): string {
  return `/api/uploads/${id}`;
}

export async function recognizeImage(
  db: Db,
  config: Config,
  log: FastifyBaseLogger,
  householdId: string,
  userId: string,
  input: Buffer,
): Promise<OcrResultDto> {
  const image = await prepareImage(input);

  let engine: OcrResultDto["engine"] = "tesseract";
  let text: string;
  let analysis: OcrAnalysis;
  const ai = config.ANTHROPIC_API_KEY
    ? await readWithClaude(image.stored, { apiKey: config.ANTHROPIC_API_KEY, model: config.AI_OCR_MODEL }).catch(
        (err: unknown) => {
          // KI nicht erreichbar oder abgelehnt: still auf Tesseract zurückfallen.
          log.warn({ err }, "KI-Texterkennung fehlgeschlagen, nutze Tesseract");
          return null;
        },
      )
    : null;
  if (ai) {
    engine = "claude";
    text = ai.fullText;
    analysis = {
      kind: ai.kind,
      title: ai.title,
      servings: ai.servings,
      lines: ai.lines.map((t) => ({ text: t.trim(), uncertain: false })).filter((l) => l.text),
    };
  } else {
    let result;
    try {
      result = await runTesseract(image.ocr, image.ocrWidth, { binary: config.TESSERACT_BIN, lang: config.OCR_LANG });
    } catch (err) {
      log.error({ err }, "Tesseract fehlgeschlagen");
      throw new ApiError(500, "internal_error", "Die Texterkennung ist auf dem Server nicht verfügbar.");
    }
    text = result.text;
    analysis = analyzeOcr(result.lines);
  }

  await mkdir(config.UPLOAD_DIR, { recursive: true });
  const [row] = await db
    .insert(uploads)
    .values({
      householdId,
      fileName: "pending",
      width: image.width,
      height: image.height,
      ocrText: text,
      ocrEngine: engine,
      createdBy: userId,
    })
    .returning({ id: uploads.id });
  const fileName = `${row!.id}.jpg`;
  await writeFile(path.join(config.UPLOAD_DIR, fileName), image.stored);
  await db.update(uploads).set({ fileName }).where(eq(uploads.id, row!.id));

  return { uploadId: row!.id, imageUrl: uploadUrl(row!.id), engine, text, analysis };
}

export async function readUpload(db: Db, config: Config, householdId: string, id: string): Promise<Buffer> {
  const [row] = await db
    .select({ fileName: uploads.fileName })
    .from(uploads)
    .where(and(eq(uploads.id, id), eq(uploads.householdId, householdId)))
    .limit(1);
  if (!row) throw new ApiError(404, "not_found", "Dieses Bild gibt es nicht (mehr).");
  try {
    // Dateiname stammt aus der Datenbank (UUID), nie aus der Anfrage.
    return await readFile(path.join(config.UPLOAD_DIR, path.basename(row.fileName)));
  } catch {
    throw new ApiError(404, "not_found", "Die Bilddatei fehlt.");
  }
}

/** Löscht ein Foto, wenn kein Rezept es mehr verwendet. */
export async function deleteUploadIfUnused(db: Db, config: Config, id: string) {
  const [used] = await db.select({ id: recipes.id }).from(recipes).where(eq(recipes.uploadId, id)).limit(1);
  if (used) return;
  const [row] = await db.delete(uploads).where(eq(uploads.id, id)).returning({ fileName: uploads.fileName });
  if (row) await unlink(path.join(config.UPLOAD_DIR, path.basename(row.fileName))).catch(() => undefined);
}
