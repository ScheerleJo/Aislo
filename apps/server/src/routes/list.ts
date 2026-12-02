import {
  CATEGORIES,
  addItemRequestSchema,
  bulkAddRequestSchema,
  updateItemRequestSchema,
  type AddItemResponse,
  type ListResponse,
} from "@aislo/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../db/index.js";
import { requireUser } from "../auth/plugin.js";
import { requireHouseholdId } from "../households.js";
import { addItem, addItems, clearChecked, deleteItem, getList, getProducts, updateItem } from "../list.js";
import type { Realtime } from "../realtime.js";

const idParams = z.object({ id: z.uuid({ error: "Ungültige ID." }) });

export function listRoutes(db: Db, realtime: Realtime) {
  return async (app: FastifyInstance) => {
    const context = async (request: Parameters<typeof requireUser>[0]) => {
      const user = requireUser(request);
      return { user, householdId: await requireHouseholdId(db, user.id) };
    };
    const changed = (householdId: string, userId: string) =>
      realtime.publish(householdId, { type: "list.changed", by: userId });

    app.get("/categories", async () => CATEGORIES);

    app.get("/products", async (request) => {
      const { householdId } = await context(request);
      return getProducts(db, householdId);
    });

    app.get("/list", async (request) => {
      const { householdId } = await context(request);
      const response: ListResponse = { items: await getList(db, householdId) };
      return response;
    });

    app.post("/list/items", async (request, reply) => {
      const { user, householdId } = await context(request);
      const input = addItemRequestSchema.parse(request.body);
      const result: AddItemResponse = await addItem(db, householdId, user.id, input.text, input.id);
      changed(householdId, user.id);
      return reply.status(result.merged ? 200 : 201).send(result);
    });

    app.post("/list/items/bulk", async (request) => {
      const { user, householdId } = await context(request);
      const { texts } = bulkAddRequestSchema.parse(request.body);
      const result = await addItems(db, householdId, user.id, texts);
      changed(householdId, user.id);
      return result;
    });

    app.patch("/list/items/:id", async (request) => {
      const { user, householdId } = await context(request);
      const { id } = idParams.parse(request.params);
      const input = updateItemRequestSchema.parse(request.body);
      const item = await updateItem(db, householdId, user.id, id, input);
      changed(householdId, user.id);
      return item;
    });

    app.delete("/list/items/:id", async (request, reply) => {
      const { user, householdId } = await context(request);
      const { id } = idParams.parse(request.params);
      await deleteItem(db, householdId, id);
      changed(householdId, user.id);
      return reply.status(204).send();
    });

    app.post("/list/clear-checked", async (request) => {
      const { user, householdId } = await context(request);
      const removed = await clearChecked(db, householdId);
      if (removed > 0) changed(householdId, user.id);
      return { removed };
    });
  };
}
