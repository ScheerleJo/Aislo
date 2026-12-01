import { fileURLToPath } from "node:url";
import path from "node:path";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { schema, type Db } from "./index.js";

export function migrationsFolder(): string {
  // Im Bundle (dist/index.js) und im Quellcode (src/db/postgres.ts) liegt
  // der drizzle-Ordner an unterschiedlicher Tiefe; per Umgebung überschreibbar.
  if (process.env.MIGRATIONS_DIR) return process.env.MIGRATIONS_DIR;
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.basename(here) === "db"
    ? path.resolve(here, "../../drizzle")
    : path.resolve(here, "../drizzle");
}

export async function connectPostgres(databaseUrl: string) {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 10 });
  const db = drizzle(pool, { schema }) as unknown as Db;
  await migrate(drizzle(pool), { migrationsFolder: migrationsFolder() });
  return { db, close: () => pool.end() };
}
