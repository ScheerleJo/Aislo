import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema.js";

export { schema };

/**
 * Gemeinsamer Typ für node-postgres (Produktion) und PGlite (Tests).
 */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
