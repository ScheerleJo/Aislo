import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Config } from "../config.js";
import type { Db } from "../db/index.js";
import { ApiError } from "../errors.js";
import { requireUser } from "../auth/plugin.js";
import { requireHouseholdId } from "../households.js";
import type { Realtime } from "../realtime.js";

/**
 * Schutz gegen Cross-Site-WebSocket-Hijacking: Browser schicken das
 * Session-Cookie bei jedem WebSocket mit, daher nur eigene Origins erlauben.
 * Native Apps senden keinen Origin-Header.
 */
function originAllowed(request: FastifyRequest, config: Config): boolean {
  const origin = request.headers.origin;
  if (!origin) return true;
  if (config.CORS_ORIGINS.includes(origin)) return true;
  try {
    return new URL(origin).host === request.headers.host;
  } catch {
    return false;
  }
}

const PING_INTERVAL_MS = 25_000;

export function wsRoutes(db: Db, config: Config, realtime: Realtime) {
  return async (app: FastifyInstance) => {
    app.get(
      "/ws",
      {
        websocket: true,
        preValidation: async (request) => {
          if (!originAllowed(request, config)) {
            throw new ApiError(403, "forbidden", "Origin nicht erlaubt.");
          }
          const user = requireUser(request);
          (request as FastifyRequest & { householdId?: string }).householdId =
            await requireHouseholdId(db, user.id);
        },
      },
      (socket, request) => {
        const householdId = (request as FastifyRequest & { householdId: string }).householdId;
        realtime.add(householdId, socket);
        socket.send(JSON.stringify({ type: "hello" }));
        // Hält die Verbindung durch Reverse Proxys offen (Nginx trennt nach 60 s Stille).
        const ping = setInterval(() => socket.ping(), PING_INTERVAL_MS);
        socket.on("close", () => clearInterval(ping));
      },
    );
  };
}
