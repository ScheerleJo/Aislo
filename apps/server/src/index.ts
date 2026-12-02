import { loadConfig } from "./config.js";
import { connectPostgres } from "./db/postgres.js";
import { buildApp } from "./app.js";

const config = loadConfig();
const { db, close } = await connectPostgres(config.DATABASE_URL);
const app = await buildApp(db, config);

const shutdown = async (signal: string) => {
  app.log.info(`${signal} empfangen, fahre herunter`);
  await app.close();
  await close();
  process.exit(0);
};
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

await app.listen({ host: config.HOST, port: config.PORT });
