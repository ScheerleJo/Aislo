import {
  addRecipeToListRequestSchema,
  createRecipeRequestSchema,
  previewRecipeRequestSchema,
  updateRecipeRequestSchema,
} from "@aislo/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Config } from "../config.js";
import type { Db } from "../db/index.js";
import { requireUser } from "../auth/plugin.js";
import { requireHouseholdId } from "../households.js";
import type { Realtime } from "../realtime.js";
import type { FetchOptions } from "../recipes/fetch.js";
import {
  addRecipeToList,
  createRecipe,
  deleteRecipe,
  getRecipe,
  listRecipes,
  previewRecipe,
  removeRecipeFromList,
  updateRecipe,
} from "../recipes/service.js";

const idParams = z.object({ id: z.uuid({ error: "Ungültige ID." }) });
const listQuery = z.object({ q: z.string().max(100).optional() });

export function recipeRoutes(db: Db, config: Config, realtime: Realtime, fetchOptions?: FetchOptions) {
  return async (app: FastifyInstance) => {
    const context = async (request: FastifyRequest) => {
      const user = requireUser(request);
      return { user, householdId: await requireHouseholdId(db, user.id) };
    };
    const changed = (householdId: string, userId: string) =>
      realtime.publish(householdId, { type: "list.changed", by: userId });

    app.post(
      "/recipes/preview",
      // Jeder Aufruf lädt eine fremde Seite: begrenzen.
      { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } },
      async (request) => {
        const { householdId } = await context(request);
        const { url } = previewRecipeRequestSchema.parse(request.body);
        return previewRecipe(db, householdId, url, fetchOptions);
      },
    );

    app.get("/recipes", async (request) => {
      const { householdId } = await context(request);
      const { q } = listQuery.parse(request.query);
      return listRecipes(db, householdId, q);
    });

    app.post("/recipes", async (request, reply) => {
      const { user, householdId } = await context(request);
      const input = createRecipeRequestSchema.parse(request.body);
      const result = await createRecipe(db, householdId, user.id, input);
      if (result.list) changed(householdId, user.id);
      return reply.status(201).send(result);
    });

    app.get("/recipes/:id", async (request) => {
      const { householdId } = await context(request);
      const { id } = idParams.parse(request.params);
      return getRecipe(db, householdId, id);
    });

    app.patch("/recipes/:id", async (request) => {
      const { householdId } = await context(request);
      const { id } = idParams.parse(request.params);
      return updateRecipe(db, householdId, id, updateRecipeRequestSchema.parse(request.body));
    });

    app.delete("/recipes/:id", async (request, reply) => {
      const { user, householdId } = await context(request);
      const { id } = idParams.parse(request.params);
      await deleteRecipe(db, config, householdId, id);
      changed(householdId, user.id);
      return reply.status(204).send();
    });

    app.post("/recipes/:id/add-to-list", async (request) => {
      const { user, householdId } = await context(request);
      const { id } = idParams.parse(request.params);
      const input = addRecipeToListRequestSchema.parse(request.body ?? {});
      const result = await addRecipeToList(db, householdId, user.id, id, input);
      changed(householdId, user.id);
      return result;
    });

    app.post("/recipes/:id/remove-from-list", async (request) => {
      const { user, householdId } = await context(request);
      const { id } = idParams.parse(request.params);
      const result = await removeRecipeFromList(db, householdId, id);
      changed(householdId, user.id);
      return result;
    });
  };
}
