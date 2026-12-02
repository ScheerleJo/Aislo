/**
 * Prüft den Rezept-Import an echten Seiten, ohne Datenbank.
 *   npx tsx scripts/check-import.ts <url> [<url> …]
 * Markiert Zutaten, die vermutlich falsch erkannt wurden (Kategorie
 * "Sonstiges", Ziffern im Namen, sehr lange Namen).
 */
import { formatQuantity, guessCategory, isPantryItem, parseIngredient } from "@aislo/shared";
import { extractRecipe } from "../src/recipes/extract.js";
import { fetchPage } from "../src/recipes/fetch.js";

const urls = process.argv.slice(2);
if (urls.length === 0) {
  console.error("Aufruf: npx tsx scripts/check-import.ts <url> [<url> …]");
  process.exit(1);
}

let ok = 0;
let flagged = 0;
for (const url of urls) {
  try {
    const page = await fetchPage(url);
    const recipe = extractRecipe(page.html, page.url);
    if (!recipe) {
      console.log(`\n✗ ${url}\n  kein Rezept gefunden`);
      continue;
    }
    console.log(`\n✓ ${recipe.title} (${recipe.servings ?? "?"} Portionen, ${recipe.ingredients.length} Zutaten)`);
    for (const raw of recipe.ingredients) {
      const p = parseIngredient(raw);
      const category = guessCategory(p.name, p.unit);
      const suspicious = category === "sonstiges" || /\d/.test(p.name) || p.name.length > 30;
      if (suspicious) flagged++;
      const shown = [formatQuantity(p.quantity, p.unit), p.name].filter(Boolean).join(" ");
      console.log(
        `  ${suspicious ? "?" : " "} ${shown.padEnd(32)} ${category.padEnd(13)} ${isPantryItem(p.name, p.unit, category) ? "Vorrat" : "      "}  ← ${raw}`,
      );
    }
    ok++;
  } catch (err) {
    console.log(`\n✗ ${url}\n  ${(err as Error).message}`);
  }
  await new Promise((r) => setTimeout(r, 1000)); // höflich zur Seite
}
console.log(`\n${ok}/${urls.length} Rezepte gelesen, ${flagged} Zutaten zum Prüfen markiert (?).`);
