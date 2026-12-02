import {
  createStoreRequestSchema,
  startTripRequestSchema,
  updateStoreRequestSchema,
} from "@aislo/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Db } from "../db/index.js";
import { requireUser } from "../auth/plugin.js";
import { requireHouseholdId } from "../households.js";
import {
  createStore,
  deleteStore,
  finishTrip,
  getLayout,
  listStores,
  startTrip,
  updateStore,
} from "../stores.js";

const idParams = z.object({ id: z.uuid({ error: "Ungültige ID." }) });
const finishBody = z.object({ finishedAt: z.iso.datetime().optional() }).default({});

export function storeRoutes(db: Db) {
  return async (app: FastifyInstance) => {
    const context = async (request: FastifyRequest) => {
      const user = requireUser(request);
      return { user, householdId: await requireHouseholdId(db, user.id) };
    };

    app.get("/stores", async (request) => {
      const { householdId } = await context(request);
      return listStores(db, householdId);
    });

    app.post("/stores", async (request, reply) => {
      const { householdId } = await context(request);
      const store = await createStore(db, householdId, createStoreRequestSchema.parse(request.body));
      return reply.status(201).send(store);
    });

    app.patch("/stores/:id", async (request) => {
      const { householdId } = await context(request);
      const { id } = idParams.parse(request.params);
      return updateStore(db, householdId, id, updateStoreRequestSchema.parse(request.body));
    });

    app.delete("/stores/:id", async (request, reply) => {
      const { householdId } = await context(request);
      const { id } = idParams.parse(request.params);
      await deleteStore(db, householdId, id);
      return reply.status(204).send();
    });

    app.get("/stores/:id/layout", async (request) => {
      const { householdId } = await context(request);
      const { id } = idParams.parse(request.params);
      return getLayout(db, householdId, id);
    });

    app.post("/trips", async (request, reply) => {
      const { user, householdId } = await context(request);
      const trip = await startTrip(db, householdId, user.id, startTripRequestSchema.parse(request.body));
      return reply.status(201).send(trip);
    });

    app.post("/trips/:id/finish", async (request) => {
      const { householdId } = await context(request);
      const { id } = idParams.parse(request.params);
      const { finishedAt } = finishBody.parse(request.body ?? {});
      return finishTrip(db, householdId, id, finishedAt);
    });
  };
}
