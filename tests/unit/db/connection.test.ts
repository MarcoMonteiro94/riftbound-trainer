import { describe, expect, it } from "vitest";
import {
  databaseUrlFor,
  DB_CANCEL_TIMEOUT_SECONDS,
  DB_CONNECT_TIMEOUT_SECONDS,
  DB_MAX_LIFETIME_SECONDS,
  DB_QUERY_TIMEOUT_SECONDS,
  DB_QUEUE_TIMEOUT_SECONDS,
  DB_STATEMENT_TIMEOUT_MS,
  inspectDatabaseUrl,
  postgresClientOptions,
} from "@/lib/db/connection";

const POOLER_URL =
  "postgresql://postgres.abcdefghijklmnop:secret@aws-1-sa-east-1.pooler.supabase.com:6543/postgres?sslmode=require";
const DIRECT_URL =
  "postgresql://postgres:secret@db.abcdefghijklmnop.supabase.co:5432/postgres?sslmode=require";
const LOCAL_URL = "postgresql://postgres:postgres@127.0.0.1:55422/postgres";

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

describe("postgresClientOptions", () => {
  it("disables prepared statements and limits the pool on the transaction pooler", () => {
    const options = postgresClientOptions(POOLER_URL, { purpose: "app", env: {} });
    expect(options).toMatchObject({
      prepare: false,
      max: 1,
      connect_timeout: DB_CONNECT_TIMEOUT_SECONDS,
      idle_timeout: 20,
      query_timeout: DB_QUERY_TIMEOUT_SECONDS,
      queue_timeout: DB_QUEUE_TIMEOUT_SECONDS,
      cancel_timeout: DB_CANCEL_TIMEOUT_SECONDS,
      max_lifetime: DB_MAX_LIFETIME_SECONDS,
      connection: { statement_timeout: DB_STATEMENT_TIMEOUT_MS },
    });
    // sslmode=require is already in the URL: postgres.js parses it and we must not override it.
    expect(options).not.toHaveProperty("ssl");
  });

  it("keeps the pool at one connection in the Vercel serverless runtime", () => {
    const options = postgresClientOptions(DIRECT_URL, {
      purpose: "app",
      env: { VERCEL: "1" },
    });
    expect(options.max).toBe(1);
    expect(options.prepare).toBe(false);
    expect(options).not.toHaveProperty("ssl");
  });

  it("keeps max 1 and all hard timeouts on the serverless transaction pooler (#1109)", () => {
    const options = postgresClientOptions(POOLER_URL, {
      purpose: "app",
      env: { VERCEL: "1" },
    });
    expect(options).toMatchObject({
      prepare: false,
      max: 1,
      connect_timeout: DB_CONNECT_TIMEOUT_SECONDS,
      query_timeout: DB_QUERY_TIMEOUT_SECONDS,
      queue_timeout: DB_QUEUE_TIMEOUT_SECONDS,
      cancel_timeout: DB_CANCEL_TIMEOUT_SECONDS,
      max_lifetime: DB_MAX_LIFETIME_SECONDS,
      connection: { statement_timeout: DB_STATEMENT_TIMEOUT_MS },
    });
    expect(options).not.toHaveProperty("ssl");
  });

  it("adds require TLS automatically for Supabase hosts without sslmode", () => {
    const options = postgresClientOptions(
      "postgresql://postgres:secret@db.abcdefghijklmnop.supabase.co:5432/postgres",
      { purpose: "app", env: {} },
    );
    expect(options.ssl).toBe("require");
    expect(options.prepare).toBe(false);
  });

  it("does not force TLS on local development or tunnels", () => {
    const options = postgresClientOptions(LOCAL_URL, { purpose: "app", env: {} });
    expect(options.ssl).toBeUndefined();
    expect(options.prepare).toBe(false);
    expect(options.max).toBe(10);
  });

  it("uses a modest pool for the persistent online server", () => {
    expect(postgresClientOptions(POOLER_URL, { purpose: "online", env: {} }).max).toBe(5);
    expect(postgresClientOptions(LOCAL_URL, { purpose: "online", env: {} }).max).toBe(10);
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
