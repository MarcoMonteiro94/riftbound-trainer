import { describe, expect, it } from "vitest";
import {
  databaseUrlFor,
  DB_CONNECT_TIMEOUT_MS,
  DB_IDLE_TIMEOUT_MS,
  DB_MAX_LIFETIME_SECONDS,
  DB_ONLINE_POOLER_MAX,
  DB_POOL_MAX,
  DB_QUERY_TIMEOUT_MS,
  drizzlePostgresCredentials,
  inspectDatabaseUrl,
  normalizeMigrationDatabaseUrl,
  normalizeRuntimeDatabaseUrl,
  pgMigrationPoolOptions,
  pgPoolOptions,
} from "@/lib/db/connection";

const POOLER_URL =
  "postgresql://postgres.abcdefghijklmnop:secret@aws-1-sa-east-1.pooler.supabase.com:6543/postgres?sslmode=require";
const DIRECT_URL =
  "postgresql://postgres:secret@db.abcdefghijklmnop.supabase.co:5432/postgres?sslmode=require";
const LOCAL_URL = "postgresql://postgres:postgres@127.0.0.1:55422/postgres";
const SESSION_POOLER_URL =
  "postgresql://postgres.abcdefghijklmnop:secret@aws-1-sa-east-1.pooler.supabase.com:5432/postgres?sslmode=require";

describe("inspectDatabaseUrl", () => {
  it("recognizes the Supabase transaction pooler on port 6543", () => {
    expect(inspectDatabaseUrl(POOLER_URL)).toEqual({
      host: "aws-1-sa-east-1.pooler.supabase.com",
      port: 6543,
      transactionPooler: true,
      pooler: true,
      supabase: true,
    });
  });

  it("distinguishes the direct database from pooled connections", () => {
    expect(inspectDatabaseUrl(DIRECT_URL)).toEqual({
      host: "db.abcdefghijklmnop.supabase.co",
      port: 5432,
      transactionPooler: false,
      pooler: false,
      supabase: true,
    });
    expect(inspectDatabaseUrl(LOCAL_URL)).toEqual({
      host: "127.0.0.1",
      port: 55422,
      transactionPooler: false,
      pooler: false,
      supabase: false,
    });
  });

  it("recognizes the session pooler on 5432 as pooled but not transactional", () => {
    expect(
      inspectDatabaseUrl(
        "postgresql://postgres.abcdefghijklmnop:secret@aws-1-sa-east-1.pooler.supabase.com:5432/postgres?sslmode=require",
      ),
    ).toEqual({
      host: "aws-1-sa-east-1.pooler.supabase.com",
      port: 5432,
      transactionPooler: false,
      pooler: true,
      supabase: true,
    });
  });

  it("treats pgbouncer=true as a transaction pooler even on another port", () => {
    const info = inspectDatabaseUrl(
      "postgresql://postgres.abcdefghijklmnop:secret@aws-1-sa-east-1.pooler.supabase.com:5432/postgres?pgbouncer=true",
    );
    expect(info.transactionPooler).toBe(true);
    expect(info.pooler).toBe(true);
    expect(info.supabase).toBe(true);
  });

  it("rejects a malformed connection string", () => {
    expect(() => inspectDatabaseUrl("not a database url")).toThrow(/valid Postgres URL/);
  });
});

describe("normalizeRuntimeDatabaseUrl", () => {
  it("forces the transaction pooler port 6543 on Supabase pooler hosts", () => {
    const normalized = new URL(
      normalizeRuntimeDatabaseUrl(
        "postgresql://postgres.abcdefghijklmnop:secret@aws-1-sa-east-1.pooler.supabase.com:5432/postgres?sslmode=require",
      ),
    );
    expect(normalized.port).toBe("6543");
    // TLS is pinned by the pool options instead of sslmode's verify-full default.
    expect(normalized.searchParams.get("sslmode")).toBeNull();
  });

  it("keeps local development and tunnels untouched", () => {
    expect(normalizeRuntimeDatabaseUrl(LOCAL_URL)).toBe(LOCAL_URL);
    const tunnel = "postgresql://tunnel:secret@127.0.0.1:6543/postgres";
    expect(normalizeRuntimeDatabaseUrl(tunnel)).toBe(tunnel);
  });

  it("does not rewrite a direct Supabase host onto a nonexistent pooler port", () => {
    const normalized = new URL(normalizeRuntimeDatabaseUrl(DIRECT_URL));
    expect(normalized.hostname).toBe("db.abcdefghijklmnop.supabase.co");
    expect(normalized.port).toBe("5432");
  });
});

describe("pgPoolOptions", () => {
  it("uses the PrizeCard pg Pool bounds on the transaction pooler", () => {
    const options = pgPoolOptions(POOLER_URL, { purpose: "app", env: {} });
    expect(options).toMatchObject({
      max: DB_POOL_MAX,
      connectionTimeoutMillis: DB_CONNECT_TIMEOUT_MS,
      query_timeout: DB_QUERY_TIMEOUT_MS,
      idleTimeoutMillis: DB_IDLE_TIMEOUT_MS,
      maxLifetimeSeconds: DB_MAX_LIFETIME_SECONDS,
      keepAlive: true,
      ssl: { rejectUnauthorized: false },
    });
    const connection = new URL(options.connectionString);
    expect(connection.port).toBe("6543");
    expect(connection.searchParams.get("sslmode")).toBeNull();
    expect(options).not.toHaveProperty("prepare");
  });

  it("keeps max 10 in the Vercel serverless runtime (#1135)", () => {
    const options = pgPoolOptions(POOLER_URL, {
      purpose: "app",
      env: { VERCEL: "1" },
    });
    expect(options.max).toBe(DB_POOL_MAX);
    expect(options.max).toBe(10);
    expect(pgPoolOptions(DIRECT_URL, { purpose: "app", env: { VERCEL: "1" } }).max).toBe(10);
  });

  it("forces TLS without certificate verification for remote hosts without sslmode", () => {
    const options = pgPoolOptions(
      "postgresql://postgres:secret@db.abcdefghijklmnop.supabase.co:5432/postgres",
      { purpose: "app", env: {} },
    );
    expect(options.ssl).toEqual({ rejectUnauthorized: false });
  });

  it("does not force TLS on local development or tunnels", () => {
    const options = pgPoolOptions(LOCAL_URL, { purpose: "app", env: {} });
    expect(options.ssl).toBeUndefined();
    expect(options.connectionString).toBe(LOCAL_URL);
    expect(options.max).toBe(10);
    const tunnel = pgPoolOptions("postgresql://tunnel:secret@127.0.0.1:55432/postgres", {
      purpose: "app",
      env: {},
    });
    expect(tunnel.ssl).toBeUndefined();
    expect(new URL(tunnel.connectionString).port).toBe("55432");
  });

  it("uses a modest pool for the persistent online server", () => {
    expect(pgPoolOptions(POOLER_URL, { purpose: "online", env: {} }).max).toBe(
      DB_ONLINE_POOLER_MAX,
    );
    expect(pgPoolOptions(POOLER_URL, { purpose: "online", env: {} }).max).toBe(5);
    expect(pgPoolOptions(LOCAL_URL, { purpose: "online", env: {} }).max).toBe(10);
  });

  it("rejects a malformed connection string", () => {
    expect(() => pgPoolOptions("not a database url")).toThrow(/valid Postgres URL/);
  });
});

describe("databaseUrlFor", () => {
  it("uses the direct URL for migrations and falls back to DATABASE_URL", () => {
    expect(
      databaseUrlFor({ DATABASE_URL: POOLER_URL, DIRECT_DATABASE_URL: DIRECT_URL }, "migrations"),
    ).toBe(DIRECT_URL);
    expect(databaseUrlFor({ DATABASE_URL: POOLER_URL }, "migrations")).toBe(POOLER_URL);
    expect(
      databaseUrlFor({ DATABASE_URL: POOLER_URL, DIRECT_DATABASE_URL: "  " }, "migrations"),
    ).toBe(POOLER_URL);
  });

  it("never uses the direct URL for the app or online runtime", () => {
    const env = { DATABASE_URL: POOLER_URL, DIRECT_DATABASE_URL: DIRECT_URL };
    expect(databaseUrlFor(env, "app")).toBe(POOLER_URL);
    expect(databaseUrlFor(env, "online")).toBe(POOLER_URL);
    expect(databaseUrlFor({ DIRECT_DATABASE_URL: DIRECT_URL }, "app")).toBeUndefined();
  });
});

describe("migration TLS (#1238)", () => {
  it("removes sslmode from remote URLs without rewriting the session pooler port", () => {
    const normalized = new URL(normalizeMigrationDatabaseUrl(SESSION_POOLER_URL));
    expect(normalized.hostname).toBe("aws-1-sa-east-1.pooler.supabase.com");
    expect(normalized.port).toBe("5432");
    expect(normalized.searchParams.get("sslmode")).toBeNull();
    expect(normalized.toString()).not.toContain("uselibpqcompat");

    const direct = new URL(normalizeMigrationDatabaseUrl(DIRECT_URL));
    expect(direct.hostname).toBe("db.abcdefghijklmnop.supabase.co");
    expect(direct.searchParams.get("sslmode")).toBeNull();
  });

  it("keeps local and tunnel URLs untouched, without TLS", () => {
    expect(normalizeMigrationDatabaseUrl(LOCAL_URL)).toBe(LOCAL_URL);
    const options = pgMigrationPoolOptions(LOCAL_URL);
    expect(options).toEqual({
      connectionString: LOCAL_URL,
      max: 1,
      connectionTimeoutMillis: DB_CONNECT_TIMEOUT_MS,
      idleTimeoutMillis: DB_IDLE_TIMEOUT_MS,
    });
    expect(options).not.toHaveProperty("ssl");
  });

  it("uses the app TLS policy on remote Supabase hosts", () => {
    const options = pgMigrationPoolOptions(SESSION_POOLER_URL);
    expect(options).toMatchObject({
      max: 1,
      connectionTimeoutMillis: DB_CONNECT_TIMEOUT_MS,
      idleTimeoutMillis: DB_IDLE_TIMEOUT_MS,
      ssl: { rejectUnauthorized: false },
    });
    const connection = new URL(options.connectionString);
    expect(connection.port).toBe("5432");
    expect(connection.searchParams.get("sslmode")).toBeNull();
  });

  it("builds drizzle-kit credentials with the same TLS policy", () => {
    const remote = drizzlePostgresCredentials(SESSION_POOLER_URL);
    expect(remote).toEqual({
      host: "aws-1-sa-east-1.pooler.supabase.com",
      port: 5432,
      user: "postgres.abcdefghijklmnop",
      password: "secret",
      database: "postgres",
      ssl: { rejectUnauthorized: false },
    });
    const local = drizzlePostgresCredentials(
      "postgresql://postgres:postgres@127.0.0.1:55422/riftbound?sslmode=require",
    );
    expect(local).toMatchObject({ host: "127.0.0.1", port: 55422, database: "riftbound" });
    expect(local.ssl).toBe(false);
  });
});
