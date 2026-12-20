import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { postgresClientOptions } from "./connection";
import * as schema from "./schema";

/** Server-side Drizzle client. Import only from server code (route handlers, server actions). */
export function createDb(url = process.env.DATABASE_URL) {
  if (!url) throw new Error("DATABASE_URL is not set (see .env.example)");
  return drizzle(postgres(url, postgresClientOptions(url, { purpose: "app" })), { schema });
}

// Deck reads and writes share a client within the server process.
let db: ReturnType<typeof createDb> | undefined;
export const getDb = () => (db ??= createDb());
