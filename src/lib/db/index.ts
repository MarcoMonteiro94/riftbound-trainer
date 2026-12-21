import "server-only";
import { drizzle } from "drizzle-orm/node-postgres";
import { createPgPool } from "./pool";
import * as schema from "./schema";

/**
 * Server-side Drizzle client. Import only from server code (route handlers,
 * server actions).
 *
 * Why `pg` + `drizzle-orm/node-postgres` and not `postgres.js` (#1135): with
 * `prepare: false` through Supavisor's transaction pooler, postgres.js splits
 * every parameterized query into Parse+Describe+Flush and Bind+Execute+Sync;
 * under a burst of pipelined queries the second half could reach another
 * backend and hang until `statement_timeout`. `pg` sends the whole extended
 * protocol message in one write and never pipelines.
 */
export function createDb(url = process.env.DATABASE_URL) {
  if (!url) throw new Error("DATABASE_URL is not set (see .env.example)");
  return drizzle(createPgPool(url, { purpose: "app" }), { schema });
}

// Deck reads and writes share a pool within the server process.
let db: ReturnType<typeof createDb> | undefined;
export const getDb = () => (db ??= createDb());
