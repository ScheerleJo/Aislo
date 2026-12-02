import { createHouseholdRequestSchema, joinHouseholdRequestSchema } from "@aislo/shared";
import type { FastifyInstance } from "fastify";
import type { Db } from "../db/index.js";
import { ApiError } from "../errors.js";
import { requireUser } from "../auth/plugin.js";
import {
  createHousehold,
  getHouseholdForUser,
  joinHousehold,
  regenerateInviteCode,
} from "../households.js";

export function householdRoutes(db: Db) {
  return async (app: FastifyInstance) => {
    app.post("/households", async (request, reply) => {
      const user = requireUser(request);
      const { name } = createHouseholdRequestSchema.parse(request.body);
      await createHousehold(db, user.id, name);
      return reply.status(201).send(await getHouseholdForUser(db, user.id));
    });

    app.post(
      "/households/join",
      // Einladungscodes nicht durchprobieren lassen.
      { config: { rateLimit: { max: 10, timeWindow: "1 minute", keyGenerator: (r: { ip?: string }) => `join:${r.ip ?? "unknown"}` } } },
      async (request) => {
        const user = requireUser(request);
        const { inviteCode } = joinHouseholdRequestSchema.parse(request.body);
        await joinHousehold(db, user.id, inviteCode);
        return getHouseholdForUser(db, user.id);
      },
    );

    app.get("/households/current", async (request) => {
      const user = requireUser(request);
      const household = await getHouseholdForUser(db, user.id);
      if (!household) throw new ApiError(404, "no_household", "Du bist noch in keinem Haushalt.");
      return household;
    });

    app.post("/households/current/invite-code", async (request) => {
      const user = requireUser(request);
      await regenerateInviteCode(db, user.id);
      return getHouseholdForUser(db, user.id);
    });
  };
}
