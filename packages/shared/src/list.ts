import { z } from "zod";
import { CATEGORY_IDS, type CategoryId } from "./categories.js";

export interface ListItemDto {
  id: string;
  productId: string;
  /** Anzeigename, abhängig von der Menge im Singular oder Plural. */
  name: string;
  categoryId: CategoryId;
  quantity: number | null;
  unit: string | null;
  note: string | null;
  checked: boolean;
  checkedAt: string | null;
  checkedBy: string | null;
  createdAt: string;
  updatedAt: string;
  /** Rezepte, aus denen (ein Teil) der Menge stammt. */
  sources: { recipeId: string; title: string }[];
}

export interface ListResponse {
  items: ListItemDto[];
}

export interface ProductDto {
  id: string;
  name: string;
  categoryId: CategoryId;
  useCount: number;
}

export interface AddItemResponse {
  item: ListItemDto;
  /** true, wenn die Menge zu einem bestehenden Eintrag addiert wurde. */
  merged: boolean;
}

export const addItemRequestSchema = z.object({
  /** Optional vom Client vergeben (für Offline-Sync in Meilenstein 5). */
  id: z.uuid().optional(),
  text: z
    .string()
    .trim()
    .min(1, { error: "Bitte etwas eingeben." })
    .max(200, { error: "Höchstens 200 Zeichen." }),
});
export type AddItemRequest = z.infer<typeof addItemRequestSchema>;

export const categoryIdSchema = z.enum(CATEGORY_IDS);

export const updateItemRequestSchema = z
  .object({
    checked: z.boolean(),
    /** Freitext wie "500 g Hackfleisch": ersetzt Name, Menge und Einheit. */
    text: z.string().trim().min(1).max(200),
    note: z.string().trim().max(200).nullable(),
    /** Korrigiert die Kategorie des Produkts für den ganzen Haushalt. */
    categoryId: categoryIdSchema,
    /** Zeitpunkt des Abhakens auf dem Gerät (offline abgehakt, später übertragen). */
    checkedAt: z.iso.datetime(),
    /** Einkauf, in dem abgehakt wurde (für das Lernen der Reihenfolge). */
    tripId: z.uuid(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { error: "Keine Änderung angegeben." });
export type UpdateItemRequest = z.infer<typeof updateItemRequestSchema>;

/** Nachrichten über den WebSocket /api/ws. */
export type ServerEvent =
  | { type: "hello" }
  | { type: "list.changed"; by: string | null };
