import { randomUUID } from "node:crypto";
import path from "node:path";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import postgres from "postgres";

const MIGRATIONS = path.resolve(__dirname, "../../../supabase/migrations");
const CONNECTION_WAIT_MS = 5_000;
const CONNECTION_POLL_MS = 10;

export function requireDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set: `pnpm test:db` needs a Postgres (see .env.example)");
  }
  return url;
}

export function withDatabase(base: string, name: string): string {
  const u = new URL(base);
  u.pathname = `/${name}`;
  return u.toString();
}

export function openAdmin(url: string): postgres.Sql {
  return postgres(url, { max: 1, onnotice: () => {} });
}

async function waitForNoConnections(admin: postgres.Sql, name: string): Promise<void> {
  const deadline = Date.now() + CONNECTION_WAIT_MS;
  for (;;) {
    const [row] = await admin<{ count: number }[]>`
      select count(*)::int as count from pg_stat_activity where datname = ${name}
    `;
    const count = row?.count ?? 0;
    if (count === 0) return;
    if (Date.now() >= deadline) {
      throw new Error(
        `database ${name} still has ${count} open connection(s) ${CONNECTION_WAIT_MS}ms after teardown`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, CONNECTION_POLL_MS));
  }
}

/**
 * Drops a test database only after every client connection is gone, without
 * `with (force)`: a pool/connection still closing would otherwise be killed
 * with 57P01 and surface as an unhandled error after the tests passed.
 */
export async function dropTestDatabase(admin: postgres.Sql, name: string): Promise<void> {
  await waitForNoConnections(admin, name);
  await admin.unsafe(`drop database if exists ${name}`);
}

export interface TestDatabaseOptions {
  readonly url?: string;
  /** `null` skips automatic migrations; a path overrides the default folder. */
  readonly migrationsFolder?: string | null;
}

export interface TestDatabase {
  readonly name: string;
  readonly url: string;
  readonly admin: postgres.Sql;
  readonly sql: postgres.Sql;
  readonly pool: Pool;
  readonly db: NodePgDatabase;
  /** Extra `pg` Pool (max 1) to the test database whose idle errors fail teardown. */
  createPool(): Pool;
  /** Closes app connections, waits for Postgres to release them, then drops the database. */
  drop(): Promise<void>;
}

export async function createTestDatabase(
  prefix: string,
  options: TestDatabaseOptions = {},
): Promise<TestDatabase> {
  const baseUrl = options.url ?? requireDatabaseUrl();
  const name = `${prefix}_${randomUUID().replaceAll("-", "")}`;
  const admin = openAdmin(baseUrl);
  await admin.unsafe(`create database ${name}`);
  const sql = postgres(withDatabase(baseUrl, name), { max: 1, onnotice: () => {} });

  const poolErrors: unknown[] = [];
  const trackPool = (pool: Pool): Pool => {
    pool.on("error", (error) => {
      poolErrors.push(error);
    });
    return pool;
  };
  const pool = trackPool(new Pool({ connectionString: withDatabase(baseUrl, name), max: 1 }));
  const db = drizzle(pool);
  const migrationsFolder =
    options.migrationsFolder === undefined ? MIGRATIONS : options.migrationsFolder;
  try {
    if (migrationsFolder !== null) await migrate(db, { migrationsFolder });
  } catch (error) {
    await pool.end().catch(() => {});
    await sql.end().catch(() => {});
    await dropTestDatabase(admin, name).catch(() => {});
    await admin.end().catch(() => {});
    throw error;
  }

  let dropped = false;
  return {
    name,
    url: withDatabase(baseUrl, name),
    admin,
    sql,
    pool,
    db,
    createPool: () =>
      trackPool(new Pool({ connectionString: withDatabase(baseUrl, name), max: 1 })),
    drop: async () => {
      if (dropped) return;
      dropped = true;
      let failure: unknown;
      try {
        await pool.end();
        await sql.end();
        await dropTestDatabase(admin, name);
      } catch (error) {
        failure = error;
      } finally {
        await admin.end().catch(() => {});
      }
      const errors = failure === undefined ? poolErrors : [...poolErrors, failure];
      if (errors.length > 0) {
        const detail = errors
          .map((error) => (error instanceof Error ? error.message : String(error)))
          .join("; ");
        throw new AggregateError(errors, `Postgres error(s) in ${name}: ${detail}`);
      }
    },
  };
}
