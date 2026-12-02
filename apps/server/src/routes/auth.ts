import {
  loginRequestSchema,
  registerRequestSchema,
  type AuthResponse,
  type MeResponse,
} from "@aislo/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { Config } from "../config.js";
import type { Db } from "../db/index.js";
import { users } from "../db/schema.js";
import { ApiError } from "../errors.js";
import { getHouseholdForUser } from "../households.js";
import { hashPassword, verifyAgainstDummy, verifyPassword } from "../auth/password.js";
import { createSession, deleteSession } from "../auth/sessions.js";
import { clearSessionCookie, requireUser, setSessionCookie } from "../auth/plugin.js";

export function authRoutes(db: Db, config: Config) {
  return async (app: FastifyInstance) => {
    // Strengeres Limit gegen Passwort-Raten.
    const rateLimit = { max: 10, timeWindow: "1 minute", keyGenerator: (r: { ip?: string }) => `auth:${r.ip ?? "unknown"}` };

    app.post("/auth/register", { config: { rateLimit } }, async (request, reply) => {
      if (!config.ALLOW_REGISTRATION) {
        throw new ApiError(403, "registration_disabled", "Neue Accounts sind auf diesem Server deaktiviert.");
      }
      const input = registerRequestSchema.parse(request.body);
      const passwordHash = await hashPassword(input.password);
      const [user] = await db
        .insert(users)
        .values({ email: input.email, displayName: input.displayName, passwordHash })
        .onConflictDoNothing()
        .returning({ id: users.id, email: users.email, displayName: users.displayName });
      if (!user) {
        throw new ApiError(409, "email_taken", "Diese E-Mail-Adresse ist schon registriert.", {
          email: "Diese E-Mail-Adresse ist schon registriert.",
        });
      }
      const session = await createSession(db, user.id, config.SESSION_TTL_DAYS);
      setSessionCookie(reply, config, session.token, session.expiresAt);
      const response: AuthResponse = { user, household: null, token: session.token };
      return reply.status(201).send(response);
    });

    app.post("/auth/login", { config: { rateLimit } }, async (request, reply) => {
      const input = loginRequestSchema.parse(request.body);
      const [row] = await db
        .select()
        .from(users)
        .where(eq(users.email, input.email))
        .limit(1);
      const ok = row?.passwordHash
        ? await verifyPassword(row.passwordHash, input.password)
        : await verifyAgainstDummy(input.password);
      if (!row || !ok) {
        throw new ApiError(401, "invalid_credentials", "E-Mail oder Passwort ist falsch.");
      }
      const session = await createSession(db, row.id, config.SESSION_TTL_DAYS);
      setSessionCookie(reply, config, session.token, session.expiresAt);
      const user = { id: row.id, email: row.email, displayName: row.displayName };
      const response: AuthResponse = {
        user,
        household: await getHouseholdForUser(db, row.id),
        token: session.token,
      };
      return response;
    });

    app.post("/auth/logout", async (request, reply) => {
      if (request.sessionToken) await deleteSession(db, request.sessionToken);
      clearSessionCookie(reply, config);
      return reply.status(204).send();
    });

    app.get("/me", async (request) => {
      const user = requireUser(request);
      const response: MeResponse = { user, household: await getHouseholdForUser(db, user.id) };
      return response;
    });
  };
}
