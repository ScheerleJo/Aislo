import { parseServings } from "@aislo/shared";

export interface ExtractedRecipe {
  title: string;
  imageUrl: string | null;
  servings: number | null;
  ingredients: string[];
}

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", frac12: "½", frac14: "¼", frac34: "¾",
  auml: "ä", ouml: "ö", uuml: "ü", Auml: "Ä", Ouml: "Ö", Uuml: "Ü", szlig: "ß", ndash: "–", mdash: "—",
  hellip: "…", deg: "°", eacute: "é", egrave: "è",
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return NAMED[code] ?? m;
  });
}

function cleanText(value: unknown): string {
  if (typeof value !== "string") return "";
  return decodeEntities(value.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function isRecipe(node: Record<string, unknown>): boolean {
  const type = node["@type"];
  return type === "Recipe" || (Array.isArray(type) && type.includes("Recipe"));
}

function findRecipes(node: unknown, out: Record<string, unknown>[]) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const n of node) findRecipes(n, out);
    return;
  }
  const obj = node as Record<string, unknown>;
  if (isRecipe(obj)) out.push(obj);
  for (const value of Object.values(obj)) findRecipes(value, out);
}

function imageFrom(value: unknown, base: string): string | null {
  const first = Array.isArray(value) ? value[0] : value;
  const raw =
    typeof first === "string"
      ? first
      : first && typeof first === "object"
        ? (first as { url?: unknown; contentUrl?: unknown }).url ?? (first as { contentUrl?: unknown }).contentUrl
        : null;
  if (typeof raw !== "string" || !raw) return null;
  try {
    const url = new URL(decodeEntities(raw), base);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function ingredientsFrom(value: unknown): string[] {
  const list = Array.isArray(value) ? value : typeof value === "string" ? value.split(/\n/) : [];
  return list.map(cleanText).filter((s) => s.length > 0 && s.length <= 300);
}

function fromJsonLd(html: string, base: string): ExtractedRecipe | null {
  const scripts = html.matchAll(/<script[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi);
  for (const [, body] of scripts) {
    let data: unknown;
    try {
      data = JSON.parse(body!.trim().replace(/^<!--|-->$/g, ""));
    } catch {
      continue;
    }
    const found: Record<string, unknown>[] = [];
    findRecipes(data, found);
    for (const recipe of found) {
      const ingredients = ingredientsFrom(recipe.recipeIngredient ?? recipe.ingredients);
      if (ingredients.length === 0) continue;
      return {
        title: cleanText(recipe.name) || "Rezept",
        imageUrl: imageFrom(recipe.image, base),
        servings: parseServings(recipe.recipeYield),
        ingredients,
      };
    }
  }
  return null;
}

function meta(html: string, property: string): string | null {
  const re = new RegExp(
    `<meta[^>]+(?:property|name)=["']${property}["'][^>]*content=["']([^"']*)["']|<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${property}["']`,
    "i",
  );
  const m = html.match(re);
  return m ? decodeEntities(m[1] ?? m[2] ?? "").trim() || null : null;
}

/** Fallback für Seiten ohne JSON-LD: Microdata (itemprop="recipeIngredient"). */
function fromMicrodata(html: string, base: string): ExtractedRecipe | null {
  const ingredients = [
    ...html.matchAll(/<(\w+)[^>]*itemprop=["'](?:recipeIngredient|ingredients)["'][^>]*>([\s\S]*?)<\/\1>/gi),
  ]
    .map((m) => cleanText(m[2]))
    .filter(Boolean);
  if (ingredients.length === 0) return null;
  const yieldMatch = html.match(/itemprop=["']recipeYield["'][^>]*(?:content=["']([^"']+)["'][^>]*>|>([^<]+)<)/i);
  const title =
    meta(html, "og:title") ?? cleanText(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]) ?? "Rezept";
  const image = meta(html, "og:image");
  return {
    title: title || "Rezept",
    imageUrl: image ? imageFrom(image, base) : null,
    servings: parseServings(yieldMatch?.[1] ?? yieldMatch?.[2]),
    ingredients,
  };
}

/** Liest das Rezept aus einer Seite (schema.org/Recipe). null, wenn keins gefunden wird. */
export function extractRecipe(html: string, url: string): ExtractedRecipe | null {
  return fromJsonLd(html, url) ?? fromMicrodata(html, url);
}
