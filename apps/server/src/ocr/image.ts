import sharp from "sharp";
import { ApiError } from "../errors.js";

/** Größte Kantenlänge, die gespeichert wird (reicht zum Lesen, spart Platz). */
const STORE_MAX = 2000;
/** Tesseract liest kleine Schrift besser bei mehr Pixeln, aber nicht unbegrenzt. */
const OCR_MAX = 2600;

export interface PreparedImage {
  /** Für die Ablage: JPEG, richtig gedreht, ohne EXIF (kein GPS-Ort). */
  stored: Buffer;
  width: number;
  height: number;
  /** Für die Texterkennung: Graustufen-PNG. */
  ocr: Buffer;
  ocrWidth: number;
}

export async function prepareImage(input: Buffer): Promise<PreparedImage> {
  let meta;
  try {
    meta = await sharp(input, { failOn: "error" }).metadata();
  } catch {
    throw new ApiError(400, "validation_failed", "Das Bild konnte nicht gelesen werden (JPEG, PNG oder WebP).");
  }
  if (!meta.width || !meta.height || !["jpeg", "png", "webp", "heif", "gif"].includes(meta.format ?? "")) {
    throw new ApiError(400, "validation_failed", "Bitte ein Foto als JPEG, PNG oder WebP hochladen.");
  }
  if (meta.width * meta.height > 60_000_000) {
    throw new ApiError(400, "validation_failed", "Das Bild ist zu groß.");
  }

  // rotate() ohne Winkel dreht nach EXIF; Metadaten werden dabei nicht übernommen.
  const base = sharp(input).rotate();
  const stored = await base
    .clone()
    .resize({ width: STORE_MAX, height: STORE_MAX, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
  // Kleine Screenshots vergrößern, große Fotos begrenzen. Kein Schärfen oder
  // Kontrastspreizen: das hat bei Fotos die Spaltenerkennung verschlechtert.
  const longest = Math.max(meta.width, meta.height);
  const scale = longest < 1200 ? 2 : longest > OCR_MAX ? OCR_MAX / longest : 1;
  const target = Math.round(longest * scale);
  const ocr = await base
    .clone()
    // "inside" gilt für die gedrehte Ausrichtung, Hoch- und Querformat passen also beide.
    .resize({ width: target, height: target, fit: "inside" })
    .grayscale()
    .png()
    .toBuffer({ resolveWithObject: true });

  return {
    stored: stored.data,
    width: stored.info.width,
    height: stored.info.height,
    ocr: ocr.data,
    ocrWidth: ocr.info.width,
  };
}
