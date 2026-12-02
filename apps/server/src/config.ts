import { z } from "zod";

const bool = (fallback: boolean) =>
  z
    .enum(["true", "false", "1", "0", "yes", "no"])
    .optional()
    .transform((v) => (v === undefined ? fallback : ["true", "1", "yes"].includes(v)));

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL fehlt"),
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().int().positive().default(3000),
  /** Neue Accounts erlauben. Nach dem Anlegen eurer Accounts auf false setzen. */
  ALLOW_REGISTRATION: bool(true),
  /** Secure-Cookies (nur über HTTPS). Hinter Nginx Proxy Manager: true. */
  COOKIE_SECURE: bool(true),
  /** X-Forwarded-For vom Reverse Proxy vertrauen (für Rate-Limits, Logs). */
  TRUST_PROXY: bool(false),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(180),
  /** Anfragen pro Minute und angemeldeter Person (ohne Anmeldung: pro IP). */
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(600),
  /** Kommagetrennte Origins für CORS, nur für die Entwicklung (Expo-Dev-Server). */
  CORS_ORIGINS: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : [])),
  /** Ordner mit dem Web-Build der App; wird vom Server mit ausgeliefert. */
  WEB_DIST: z.string().optional(),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  /** Ablage für hochgeladene Fotos (im Docker-Image ein Volume). */
  UPLOAD_DIR: z.string().default("./data/uploads"),
  /** Tesseract-Programm und Sprache für die Texterkennung. */
  TESSERACT_BIN: z.string().default("tesseract"),
  OCR_LANG: z.string().default("deu"),
  /**
   * Optional: mit einem Anthropic-API-Schlüssel liest Claude die Fotos
   * (erkennt auch Handschrift). Ohne Schlüssel bleibt alles lokal (Tesseract).
   */
  ANTHROPIC_API_KEY: z.string().optional(),
  AI_OCR_MODEL: z.string().default("claude-opus-5-5"),
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `  ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Ungültige Konfiguration:\n${details}`);
  }
  return parsed.data;
}
