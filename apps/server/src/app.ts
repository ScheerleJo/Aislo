import { existsSync } from "node:fs";
import path from "node:path";
import Fastify, { type FastifyServerOptions } from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import websocket from "@fastify/websocket";
import multipart from "@fastify/multipart";
import type { Config } from "./config.js";
import type { Db } from "./db/index.js";
import { notFoundBody, registerErrorHandling } from "./errors.js";
import { registerAuth } from "./auth/plugin.js";
import { authRoutes } from "./routes/auth.js";
import { householdRoutes } from "./routes/households.js";
import { listRoutes } from "./routes/list.js";
import { recipeRoutes } from "./routes/recipes.js";
import { MAX_UPLOAD_BYTES, uploadRoutes } from "./routes/uploads.js";
import { storeRoutes } from "./routes/stores.js";
import type { FetchOptions } from "./recipes/fetch.js";
import { wsRoutes } from "./routes/ws.js";
import { Realtime } from "./realtime.js";

declare module "fastify" {
  interface FastifyInstance {
    realtime: Realtime;
  }
}

export async function buildApp(
  db: Db,
  config: Config,
  opts: FastifyServerOptions = {},
  extra: { fetchOptions?: FetchOptions } = {},
) {
  const app = Fastify({
    trustProxy: config.TRUST_PROXY,
    logger: { level: config.LOG_LEVEL },
    bodyLimit: 1024 * 1024,
    ...opts,
  });

  registerErrorHandling(app);
  await app.register(cookie);
  if (config.CORS_ORIGINS.length > 0) {
    await app.register(cors, { origin: config.CORS_ORIGINS, credentials: true });
  }
  await app.register(rateLimit, {
    max: 300,
    timeWindow: "1 minute",
    keyGenerator: (request) => request.ip ?? "unknown",
  });
  await app.register(websocket);
  await app.register(multipart, { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });
  registerAuth(app, db, config);
  const realtime = new Realtime();
  app.decorate("realtime", realtime);
  app.addHook("onClose", async () => realtime.closeAll());

  await app.register(
    async (api) => {
      api.get("/health", async () => ({ ok: true }));
      await api.register(authRoutes(db, config));
      await api.register(householdRoutes(db));
      await api.register(listRoutes(db, realtime));
      await api.register(recipeRoutes(db, config, realtime, extra.fetchOptions));
      await api.register(uploadRoutes(db, config));
      await api.register(storeRoutes(db));
      await api.register(wsRoutes(db, config, realtime));
    },
    { prefix: "/api" },
  );

  const webDist =
    config.WEB_DIST && existsSync(path.join(config.WEB_DIST, "index.html"))
      ? path.resolve(config.WEB_DIST)
      : null;
  if (webDist) {
    await app.register(fastifyStatic, { root: webDist, wildcard: false });
  }

  app.setNotFoundHandler((request, reply) => {
    // Single-Page-App: unbekannte Pfade außerhalb von /api liefern index.html.
    // Pfade mit Dateiendung (fehlende JS-/Bild-Dateien) bekommen ein echtes 404.
    const pathname = request.url.split("?")[0] ?? "";
    const isAppRoute = !pathname.startsWith("/api/") && !/\.[a-z0-9]+$/i.test(pathname);
    if (webDist && request.method === "GET" && isAppRoute) {
      return reply.sendFile("index.html");
    }
    return reply.status(404).send(notFoundBody(request.method, request.url));
  });

  return app;
}
