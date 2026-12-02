import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { buildApp } from "../src/app.js";
import { loadConfig, type Config } from "../src/config.js";
import { schema, type Db } from "../src/db/index.js";

const migrationsFolder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../drizzle");

export async function setup(env: Record<string, string> = {}, extra: Parameters<typeof buildApp>[3] = {}) {
  const client = new PGlite();
  const raw = drizzle(client, { schema });
  await migrate(raw, { migrationsFolder });
  const db = raw as unknown as Db;
  const config: Config = loadConfig({
    DATABASE_URL: "pglite://memory",
    COOKIE_SECURE: "false",
    LOG_LEVEL: "error",
    ...env,
  });
  const app = await buildApp(db, config, process.env.TEST_LOG ? {} : { logger: false }, extra);
  return {
    app,
    db,
    close: async () => {
      await app.close();
      await client.close();
    },
  };
}

type App = Awaited<ReturnType<typeof setup>>["app"];

let counter = 0;

/** Registriert einen Nutzer und liefert das Session-Cookie für Folgeanfragen. */
export async function registerUser(app: App, overrides: Partial<{ email: string; displayName: string; password: string }> = {}) {
  counter++;
  const payload = {
    email: overrides.email ?? `person${counter}@example.com`,
    displayName: overrides.displayName ?? `Person ${counter}`,
    password: overrides.password ?? "ein-sicheres-passwort",
  };
  const res = await app.inject({ method: "POST", url: "/api/auth/register", payload });
  if (res.statusCode !== 201) throw new Error(`register failed: ${res.statusCode} ${res.body}`);
  const cookie = res.cookies.find((c) => c.name === "aislo_session");
  if (!cookie) throw new Error("no session cookie");
  return { ...payload, cookie: `${cookie.name}=${cookie.value}`, body: res.json() };
}
