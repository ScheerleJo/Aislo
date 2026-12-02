import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerUser, setup } from "./helpers.js";

/*
 * Testbilder (test/fixtures/ocr) mit eigenen, erfundenen Inhalten:
 *  - kochbuch-foto.jpg: zweispaltige Kochbuchseite, als Handyfoto simuliert
 *    (schief, ungleichmäßiges Licht, Rauschen, Unschärfe, JPEG 70 %)
 *  - screenshot.png: Social-Media-Beitrag mit Emojis vor den Zutaten
 *  - notizen.png: Einkaufszettel aus einer Notiz-App
 * Echte Kamerafotos und Handschrift sind damit nicht abgedeckt.
 */

const claudeMock = vi.hoisted(() => ({ readWithClaude: vi.fn() }));
vi.mock("../src/ocr/claude.js", () => claudeMock);

const hasTesseract = (() => {
  try {
    execFileSync("tesseract", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();
const fixture = (name: string) =>
  readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "ocr", name));

let ctx: Awaited<ReturnType<typeof setup>>;
let cookie: string;
let uploadDir: string;

async function boot(env: Record<string, string> = {}) {
  uploadDir = mkdtempSync(path.join(tmpdir(), "aislo-uploads-"));
  ctx = await setup({ UPLOAD_DIR: uploadDir, ...env });
  const user = await registerUser(ctx.app);
  await ctx.app.inject({ method: "POST", url: "/api/households", headers: { cookie: user.cookie }, payload: { name: "H" } });
  cookie = user.cookie;
}

/** Baut eine multipart/form-data-Anfrage wie ein Browser-Formular. */
function multipart(file: Buffer, filename: string, type: string) {
  const boundary = "----aislo-test-boundary";
  const body = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`,
    ),
    file,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return { payload: body, headers: { "content-type": `multipart/form-data; boundary=${boundary}` } };
}

const upload = (file: Buffer, name = "foto.jpg", type = "image/jpeg", c = cookie) => {
  const form = multipart(file, name, type);
  return ctx.app.inject({ method: "POST", url: "/api/uploads", payload: form.payload, headers: { ...form.headers, cookie: c } });
};

afterEach(async () => {
  await ctx.close();
  claudeMock.readWithClaude.mockReset();
});

describe.skipIf(!hasTesseract)("Texterkennung mit Tesseract", () => {
  beforeEach(() => boot());

  it("liest ein Foto einer Kochbuchseite als Rezept", async () => {
    const res = await upload(fixture("kochbuch-foto.jpg"));
    expect(res.statusCode).toBe(201);
    const result = res.json();
    expect(result).toMatchObject({ engine: "tesseract", analysis: { kind: "recipe", servings: 4 } });
    expect(result.analysis.title).toMatch(/^Linsensupp/);
    expect(result.analysis.lines.map((l: { text: string }) => l.text)).toEqual([
      "250 g braune Tellerlinsen",
      "1 Bund Suppengrün",
      "2 Zwiebeln",
      "1 EL Butter",
      "1,2 l Gemüsebrühe",
      "2 Lorbeerblätter",
      "4 Wiener Würstchen",
      "2 EL Rotweinessig",
      "Salz, Pfeffer",
    ]);
    expect(result.text).toContain("Zubereitung".toUpperCase());

    // Gespeichert ist ein JPEG ohne Metadaten, abrufbar nur im eigenen Haushalt.
    const image = await ctx.app.inject({ method: "GET", url: result.imageUrl, headers: { cookie } });
    expect(image.statusCode).toBe(200);
    expect(image.headers["content-type"]).toBe("image/jpeg");
    const meta = await sharp(image.rawPayload).metadata();
    expect(meta.exif).toBeUndefined();
    const other = await registerUser(ctx.app);
    await ctx.app.inject({ method: "POST", url: "/api/households", headers: { cookie: other.cookie }, payload: { name: "X" } });
    expect((await ctx.app.inject({ method: "GET", url: result.imageUrl, headers: { cookie: other.cookie } })).statusCode).toBe(404);
  });

  it("liest einen Social-Media-Screenshot als Rezept", async () => {
    const result = (await upload(fixture("screenshot.png"), "shot.png", "image/png")).json();
    expect(result.analysis).toMatchObject({ kind: "recipe", title: "Schnelle Tomaten-Pasta", servings: 2 });
    expect(result.analysis.lines.map((l: { text: string }) => l.text)).toEqual([
      "400 g Kirschtomaten",
      "2 Knoblauchzehen",
      "250 g Spaghetti",
      "50 g Parmesan",
      "1 Handvoll Basilikum",
      "3 EL Olivenöl",
    ]);
  });

  it("liest einen Einkaufszettel und setzt ihn auf die Liste", async () => {
    const result = (await upload(fixture("notizen.png"), "notiz.png", "image/png")).json();
    expect(result.analysis.kind).toBe("list");
    const texts = result.analysis.lines.map((l: { text: string }) => l.text);
    expect(texts).toEqual(["Milch", "2 Gurken", "Klopapier", "Brot", "6 Eier", "Kaffee", "500 g Hackfleisch"]);

    const bulk = await ctx.app.inject({ method: "POST", url: "/api/list/items/bulk", headers: { cookie }, payload: { texts } });
    expect(bulk.json()).toEqual({ added: 7, merged: 0 });
    const items = (await ctx.app.inject({ method: "GET", url: "/api/list", headers: { cookie } })).json().items;
    expect(items.find((i: { name: string }) => i.name === "Eier")).toMatchObject({ quantity: 6, categoryId: "kuehlregal" });
  });

  it("dreht Fotos nach EXIF-Ausrichtung", async () => {
    // Bild liegt quer gespeichert, EXIF sagt "um 90° drehen" (typisch für Handyfotos).
    const sideways = await sharp(fixture("notizen.png")).rotate(-90).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const result = (await upload(sideways)).json();
    expect(result.analysis.lines.map((l: { text: string }) => l.text)).toContain("Klopapier");
  });

  it("speichert ein Foto-Rezept mit Bild und Originaltext; Löschen räumt das Foto weg", async () => {
    const result = (await upload(fixture("kochbuch-foto.jpg"))).json();
    const created = await ctx.app.inject({
      method: "POST",
      url: "/api/recipes",
      headers: { cookie },
      payload: {
        title: "Linsensuppe mit Würstchen",
        servings: result.analysis.servings,
        ingredients: result.analysis.lines.map((l: { text: string }) => l.text),
        uploadId: result.uploadId,
        addToList: { servings: 2, positions: [0, 6] },
      },
    });
    expect(created.statusCode).toBe(201);
    const { recipe } = created.json();
    expect(recipe).toMatchObject({ imageUrl: result.imageUrl, servings: 4 });
    expect(recipe.sourceText).toContain("Tellerlinsen");
    const items = (await ctx.app.inject({ method: "GET", url: "/api/list", headers: { cookie } })).json().items;
    expect(items.map((i: { name: string; quantity: number }) => `${i.quantity} ${i.name}`).sort()).toEqual([
      "125 braune Tellerlinsen",
      "2 Wiener Würstchen",
    ]);

    const file = path.join(uploadDir, `${result.uploadId}.jpg`);
    expect(existsSync(file)).toBe(true);
    await ctx.app.inject({ method: "DELETE", url: `/api/recipes/${recipe.id}`, headers: { cookie } });
    expect(existsSync(file)).toBe(false);
    expect((await ctx.app.inject({ method: "GET", url: result.imageUrl, headers: { cookie } })).statusCode).toBe(404);
  });

  it("lehnt fremde Upload-IDs und kaputte Dateien ab", async () => {
    const res = await upload(Buffer.from("kein bild"), "x.jpg");
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toContain("Bild");

    const otherCtxUser = await registerUser(ctx.app);
    await ctx.app.inject({ method: "POST", url: "/api/households", headers: { cookie: otherCtxUser.cookie }, payload: { name: "X" } });
    const foreign = (await upload(fixture("notizen.png"), "n.png", "image/png", otherCtxUser.cookie)).json();
    const steal = await ctx.app.inject({
      method: "POST",
      url: "/api/recipes",
      headers: { cookie },
      payload: { title: "Fremd", ingredients: ["1 Ei"], uploadId: foreign.uploadId },
    });
    expect(steal.statusCode).toBe(404);
  });
});

describe("Optionale KI-Erkennung", () => {
  it("nutzt Claude, wenn ein API-Schlüssel gesetzt ist", async () => {
    await boot({ ANTHROPIC_API_KEY: "test-key" });
    claudeMock.readWithClaude.mockResolvedValue({
      kind: "list",
      title: null,
      servings: null,
      lines: ["Milch", "  2 Gurken "],
      fullText: "Milch\n2 Gurken",
    });
    const result = (await upload(fixture("notizen.png"), "n.png", "image/png")).json();
    expect(result).toMatchObject({
      engine: "claude",
      analysis: { kind: "list", lines: [{ text: "Milch", uncertain: false }, { text: "2 Gurken", uncertain: false }] },
    });
    expect(claudeMock.readWithClaude).toHaveBeenCalledWith(expect.any(Buffer), { apiKey: "test-key", model: "claude-opus-5-5" });
  });

  it.skipIf(!hasTesseract)("fällt auf Tesseract zurück, wenn die KI ausfällt", async () => {
    await boot({ ANTHROPIC_API_KEY: "test-key" });
    claudeMock.readWithClaude.mockRejectedValue(new Error("529 overloaded"));
    const result = (await upload(fixture("notizen.png"), "n.png", "image/png")).json();
    expect(result.engine).toBe("tesseract");
    expect(result.analysis.lines.length).toBeGreaterThan(3);
  });

  it.skipIf(!hasTesseract)("ruft ohne Schlüssel nie die KI auf", async () => {
    await boot();
    await upload(fixture("notizen.png"), "n.png", "image/png");
    expect(claudeMock.readWithClaude).not.toHaveBeenCalled();
  });
});
