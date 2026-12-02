import {
  guessCategory,
  isPantryItem,
  parseIngredient,
  scaleQuantity,
  type AddRecipeToListResponse,
  type CategoryId,
  type RecipeDto,
  type RecipeIngredientDto,
  type RecipePreviewDto,
  type RecipeSummaryDto,
} from "@aislo/shared";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { itemSources, listItems, products, recipeIngredients, recipes, uploads } from "../db/schema.js";
import type { Config } from "../config.js";
import { ApiError } from "../errors.js";
import { deleteUploadIfUnused, uploadUrl } from "../ocr/service.js";
import { addParsedItem, removeRecipeShares, type Tx } from "../list.js";
import { extractRecipe } from "./extract.js";
import { fetchPage, type FetchOptions } from "./fetch.js";

function describeIngredient(raw: string, position: number): Omit<RecipeIngredientDto, "id"> {
  const parsed = parseIngredient(raw);
  const categoryId = guessCategory(parsed.name, parsed.unit);
  return {
    position,
    raw,
    ...parsed,
    categoryId,
    pantry: isPantryItem(parsed.name, parsed.unit, categoryId),
  };
}

export async function previewRecipe(
  db: Db,
  householdId: string,
  url: string,
  fetchOptions?: FetchOptions,
): Promise<RecipePreviewDto> {
  const page = await fetchPage(url, fetchOptions);
  const recipe = extractRecipe(page.html, page.url);
  if (!recipe) {
    throw new ApiError(
      422,
      "no_recipe",
      "Auf dieser Seite wurde kein Rezept gefunden. Du kannst die Zutaten auch von Hand eintragen.",
    );
  }
  const [existing] = await db
    .select({ id: recipes.id })
    .from(recipes)
    .where(
      and(
        eq(recipes.householdId, householdId),
        eq(recipes.saved, true),
        inArray(recipes.sourceUrl, [...new Set([url, page.url])]),
      ),
    )
    .limit(1);
  return {
    title: recipe.title,
    imageUrl: recipe.imageUrl,
    sourceUrl: page.url,
    servings: recipe.servings,
    ingredients: recipe.ingredients.map(describeIngredient),
    existingId: existing?.id ?? null,
  };
}

async function onListRecipeIds(db: Db | Tx, recipeIds: string[]): Promise<Set<string>> {
  if (recipeIds.length === 0) return new Set();
  const rows = await db
    .selectDistinct({ recipeId: itemSources.recipeId })
    .from(itemSources)
    .innerJoin(listItems, eq(listItems.id, itemSources.listItemId))
    .where(and(inArray(itemSources.recipeId, recipeIds), isNull(listItems.checkedAt)));
  return new Set(rows.map((r) => r.recipeId));
}

const summaryColumns = {
  id: recipes.id,
  title: recipes.title,
  imageUrl: recipes.imageUrl,
  sourceUrl: recipes.sourceUrl,
  servings: recipes.servings,
  tags: recipes.tags,
  saved: recipes.saved,
  createdAt: recipes.createdAt,
  // Spalten bewusst voll qualifiziert: in Unterabfragen würde "id" sonst
  // auf die innere Tabelle zeigen.
  ingredientCount: sql<number>`(select count(*)::int from "recipe_ingredients" ri where ri."recipe_id" = "recipes"."id")`,
};

export async function listRecipes(db: Db, householdId: string, query?: string): Promise<RecipeSummaryDto[]> {
  const q = query?.trim();
  const rows = await db
    .select(summaryColumns)
    .from(recipes)
    .where(
      and(
        eq(recipes.householdId, householdId),
        eq(recipes.saved, true),
        q
          ? or(
              ilike(recipes.title, `%${q.replace(/[%_\\]/g, "\\$&")}%`),
              sql`exists (select 1 from unnest("recipes"."tags") t where lower(t) = lower(${q}))`,
            )
          : undefined,
      ),
    )
    .orderBy(desc(recipes.createdAt));
  const onList = await onListRecipeIds(db, rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), onList: onList.has(r.id) }));
}

export async function getRecipe(db: Db | Tx, householdId: string, id: string): Promise<RecipeDto> {
  const [row] = await db
    .select(summaryColumns)
    .from(recipes)
    .where(and(eq(recipes.id, id), eq(recipes.householdId, householdId)))
    .limit(1);
  if (!row) throw new ApiError(404, "not_found", "Dieses Rezept gibt es nicht (mehr).");
  const ingredients = await db
    .select()
    .from(recipeIngredients)
    .where(eq(recipeIngredients.recipeId, id))
    .orderBy(asc(recipeIngredients.position));
  // Kategorie-Korrekturen des Haushalts berücksichtigen.
  const known = await db
    .select({ name: products.name, categoryId: products.categoryId, key: products.key })
    .from(products)
    .where(eq(products.householdId, householdId));
  const byName = new Map(known.map((p) => [p.name.toLowerCase(), p.categoryId as CategoryId]));
  const onList = await onListRecipeIds(db, [id]);
  const [source] = await db
    .select({ text: uploads.ocrText })
    .from(recipes)
    .innerJoin(uploads, eq(uploads.id, recipes.uploadId))
    .where(eq(recipes.id, id))
    .limit(1);
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    onList: onList.has(id),
    sourceText: source?.text ?? null,
    ingredients: ingredients.map((i) => {
      const categoryId = byName.get(i.name.toLowerCase()) ?? guessCategory(i.name, i.unit);
      return {
        id: i.id,
        position: i.position,
        raw: i.raw,
        name: i.name,
        quantity: i.quantity,
        unit: i.unit,
        note: i.note,
        categoryId,
        pantry: isPantryItem(i.name, i.unit, categoryId),
      };
    }),
  };
}

export interface NewRecipe {
  title: string;
  sourceUrl: string | null;
  imageUrl: string | null;
  servings: number | null;
  ingredients: string[];
  tags: string[];
  saved: boolean;
  uploadId: string | null;
  addToList?: { servings: number | null; positions: number[] };
}

export async function createRecipe(
  db: Db,
  householdId: string,
  userId: string,
  input: NewRecipe,
): Promise<{ recipe: RecipeDto; list: AddRecipeToListResponse | null }> {
  return db.transaction(async (tx) => {
    // Gleiche Quelle nicht doppelt in der Sammlung.
    let recipeId: string | undefined;
    if (input.sourceUrl) {
      const [existing] = await tx
        .select({ id: recipes.id, saved: recipes.saved })
        .from(recipes)
        .where(and(eq(recipes.householdId, householdId), eq(recipes.sourceUrl, input.sourceUrl)))
        .orderBy(desc(recipes.saved))
        .limit(1);
      if (existing) {
        recipeId = existing.id;
        if (input.saved && !existing.saved) {
          await tx.update(recipes).set({ saved: true, updatedAt: new Date() }).where(eq(recipes.id, existing.id));
        }
      }
    }
    if (input.uploadId) {
      const [upload] = await tx
        .select({ id: uploads.id })
        .from(uploads)
        .where(and(eq(uploads.id, input.uploadId), eq(uploads.householdId, householdId)))
        .limit(1);
      if (!upload) throw new ApiError(404, "not_found", "Dieses Foto gibt es nicht (mehr).");
    }
    if (!recipeId) {
      const [created] = await tx
        .insert(recipes)
        .values({
          householdId,
          title: input.title,
          sourceUrl: input.sourceUrl,
          imageUrl: input.uploadId ? uploadUrl(input.uploadId) : input.imageUrl,
          uploadId: input.uploadId,
          servings: input.servings,
          tags: input.tags,
          saved: input.saved,
          createdBy: userId,
        })
        .returning({ id: recipes.id });
      recipeId = created!.id;
      await tx.insert(recipeIngredients).values(
        input.ingredients.map((raw, position) => {
          const parsed = parseIngredient(raw);
          return { recipeId: recipeId!, position, raw, ...parsed };
        }),
      );
    }

    let list: AddRecipeToListResponse | null = null;
    if (input.addToList) {
      const all = await tx
        .select({ id: recipeIngredients.id, position: recipeIngredients.position })
        .from(recipeIngredients)
        .where(eq(recipeIngredients.recipeId, recipeId));
      const wanted = new Set(input.addToList.positions);
      list = await addRecipeToListTx(tx, householdId, userId, recipeId, {
        servings: input.addToList.servings,
        ingredientIds: all.filter((i) => wanted.has(i.position)).map((i) => i.id),
      });
    }
    return { recipe: await getRecipe(tx, householdId, recipeId), list };
  });
}

async function addRecipeToListTx(
  tx: Tx,
  householdId: string,
  userId: string,
  recipeId: string,
  options: { servings: number | null; ingredientIds?: string[] },
): Promise<AddRecipeToListResponse> {
  const recipe = await getRecipe(tx, householdId, recipeId);
  const factor = options.servings && recipe.servings ? options.servings / recipe.servings : 1;
  const chosen = options.ingredientIds
    ? recipe.ingredients.filter((i) => options.ingredientIds!.includes(i.id))
    : recipe.ingredients.filter((i) => !i.pantry);
  if (chosen.length === 0) {
    throw new ApiError(400, "validation_failed", "Bitte mindestens eine Zutat auswählen.");
  }
  let added = 0;
  let merged = 0;
  for (const ingredient of chosen) {
    const result = await addParsedItem(
      tx,
      householdId,
      userId,
      {
        name: ingredient.name,
        quantity: scaleQuantity(ingredient.quantity, ingredient.unit, factor),
        unit: ingredient.unit,
        note: ingredient.note,
      },
      { recipeId },
    );
    if (result.merged) merged++;
    else added++;
  }
  await tx.update(recipes).set({ updatedAt: new Date() }).where(eq(recipes.id, recipeId));
  return { added, merged };
}

export function addRecipeToList(
  db: Db,
  householdId: string,
  userId: string,
  recipeId: string,
  options: { servings: number | null; ingredientIds?: string[] },
) {
  return db.transaction((tx) => addRecipeToListTx(tx, householdId, userId, recipeId, options));
}

export async function removeRecipeFromList(db: Db, householdId: string, recipeId: string) {
  return db.transaction(async (tx) => {
    await getRecipe(tx, householdId, recipeId);
    const removed = await removeRecipeShares(tx, householdId, recipeId);
    // Nicht gespeicherte Einmal-Rezepte ohne Bezug zur Liste aufräumen.
    await tx
      .delete(recipes)
      .where(
        and(
          eq(recipes.id, recipeId),
          eq(recipes.saved, false),
          sql`not exists (select 1 from "item_sources" s where s."recipe_id" = "recipes"."id")`,
        ),
      );
    return { removed };
  });
}

export async function updateRecipe(
  db: Db,
  householdId: string,
  id: string,
  update: { title?: string; tags?: string[]; saved?: boolean },
) {
  const result = await db
    .update(recipes)
    .set({ ...update, updatedAt: new Date() })
    .where(and(eq(recipes.id, id), eq(recipes.householdId, householdId)))
    .returning({ id: recipes.id });
  if (result.length === 0) throw new ApiError(404, "not_found", "Dieses Rezept gibt es nicht (mehr).");
  return getRecipe(db, householdId, id);
}

/**
 * Löscht ein Rezept aus der Sammlung. Einträge auf der Liste bleiben stehen,
 * nur der Hinweis auf das Rezept verschwindet.
 */
export async function deleteRecipe(db: Db, config: Config, householdId: string, id: string) {
  const result = await db
    .delete(recipes)
    .where(and(eq(recipes.id, id), eq(recipes.householdId, householdId)))
    .returning({ id: recipes.id, uploadId: recipes.uploadId });
  if (result.length === 0) throw new ApiError(404, "not_found", "Dieses Rezept gibt es nicht (mehr).");
  if (result[0]!.uploadId) await deleteUploadIfUnused(db, config, result[0]!.uploadId);
}
