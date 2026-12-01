import type { ApiErrorBody, ApiErrorCode } from "@aislo/shared";
import type { FastifyError, FastifyInstance } from "fastify";
import { ZodError } from "zod";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
  }
}

function body(code: ApiErrorCode, message: string, fields?: Record<string, string>): ApiErrorBody {
  return { error: fields ? { code, message, fields } : { code, message } };
}

export function zodFields(error: ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_";
    fields[key] ??= issue.message;
  }
  return fields;
}

export function registerErrorHandling(app: FastifyInstance) {
  app.setErrorHandler((err: FastifyError | Error, request, reply) => {
    if (err instanceof ApiError) {
      return reply.status(err.status).send(body(err.code, err.message, err.fields));
    }
    if (err instanceof ZodError) {
      return reply
        .status(400)
        .send(body("validation_failed", "Bitte die Eingaben prüfen.", zodFields(err)));
    }
    const status = (err as FastifyError).statusCode;
    if (status === 429) {
      return reply
        .status(429)
        .send(body("rate_limited", "Zu viele Versuche. Bitte kurz warten."));
    }
    if (status && status >= 400 && status < 500) {
      return reply.status(status).send(body("validation_failed", err.message));
    }
    request.log.error(err);
    return reply.status(500).send(body("internal_error", "Interner Fehler."));
  });
}

export function notFoundBody(method: string, url: string): ApiErrorBody {
  return body("not_found", `Nicht gefunden: ${method} ${url}`);
}
