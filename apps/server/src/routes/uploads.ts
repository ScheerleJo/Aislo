import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Config } from "../config.js";
import type { Db } from "../db/index.js";
import { ApiError } from "../errors.js";
import { requireUser } from "../auth/plugin.js";
import { requireHouseholdId } from "../households.js";
import { readUpload, recognizeImage } from "../ocr/service.js";

const idParams = z.object({ id: z.uuid({ error: "Ungültige ID." }) });
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

export function uploadRoutes(db: Db, config: Config) {
  return async (app: FastifyInstance) => {
    const context = async (request: FastifyRequest) => {
      const user = requireUser(request);
      return { user, householdId: await requireHouseholdId(db, user.id) };
    };

    app.post(
      "/uploads",
      // Texterkennung ist rechenintensiv: begrenzen.
      { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } },
      async (request, reply) => {
        const { user, householdId } = await context(request);
        const file = await request.file({ limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });
        if (!file) throw new ApiError(400, "validation_failed", "Bitte ein Foto auswählen.");
        const buffer = await file.toBuffer().catch(() => {
          throw new ApiError(413, "validation_failed", "Das Foto ist zu groß (höchstens 15 MB).");
        });
        const result = await recognizeImage(db, config, request.log, householdId, user.id, buffer);
        return reply.status(201).send(result);
      },
    );

    app.get("/uploads/:id", async (request, reply) => {
      const { householdId } = await context(request);
      const { id } = idParams.parse(request.params);
      const data = await readUpload(db, config, householdId, id);
      return reply
        .header("content-type", "image/jpeg")
        .header("cache-control", "private, max-age=31536000, immutable")
        .send(data);
    });
  };
}
