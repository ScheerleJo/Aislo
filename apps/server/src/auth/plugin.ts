import type { UserDto } from "@aislo/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Config } from "../config.js";
import type { Db } from "../db/index.js";
import { ApiError } from "../errors.js";
import { resolveSession } from "./sessions.js";

export const SESSION_COOKIE = "aislo_session";

declare module "fastify" {
  interface FastifyRequest {
    user: UserDto | null;
    sessionToken: string | null;
  }
}

/** Token aus dem Cookie (Browser) oder dem Authorization-Header (native Apps). */
function readToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (header?.startsWith("Bearer ")) return header.slice(7).trim() || null;
  return request.cookies[SESSION_COOKIE] ?? null;
}

export function setSessionCookie(
  reply: FastifyReply,
  config: Config,
  token: string,
  expiresAt: Date,
) {
  reply.setCookie(SESSION_COOKIE, token, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: config.COOKIE_SECURE,
    expires: expiresAt,
  });
}

export function clearSessionCookie(reply: FastifyReply, config: Config) {
  reply.clearCookie(SESSION_COOKIE, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: config.COOKIE_SECURE,
  });
}

export function registerAuth(app: FastifyInstance, db: Db, config: Config) {
  app.decorateRequest("user", null);
  app.decorateRequest("sessionToken", null);

  app.addHook("onRequest", async (request, reply) => {
    const token = readToken(request);
    if (!token) return;
    const session = await resolveSession(db, token, config.SESSION_TTL_DAYS);
    if (!session) {
      if (request.cookies[SESSION_COOKIE]) clearSessionCookie(reply, config);
      return;
    }
    request.user = session.user;
    request.sessionToken = token;
    if (session.renewed && request.cookies[SESSION_COOKIE] === token) {
      setSessionCookie(reply, config, token, session.expiresAt);
    }
  });
}

export function requireUser(request: FastifyRequest): UserDto {
  if (!request.user) {
    throw new ApiError(401, "unauthorized", "Bitte zuerst anmelden.");
  }
  return request.user;
}
