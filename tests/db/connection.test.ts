import { drizzle } from "drizzle-orm/node-postgres";
import { sql as rawSql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { pgPoolOptions } from "@/lib/db/connection";
import { createPgPool } from "@/lib/db/pool";

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("DATABASE_URL is not set: `pnpm test:db` needs a Postgres (see .env.example)");
}

const connection = url;
const pool = createPgPool(connection, { purpose: "app" });
const db = drizzle(pool);

afterAll(async () => {
  await pool.end();
});

function failureChain(error: unknown): string[] {
  const messages: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 5 && typeof current === "object" && current !== null; depth++) {
    const record = current as { message?: unknown; cause?: unknown };
    if (typeof record.message === "string") messages.push(record.message);
    current = record.cause;
  }
  return messages;
}

describe("database connection helper against a real Postgres (#1135)", () => {
  it("aborts a hung query with pg query_timeout and recovers on the next query", async () => {
    const fastPool = createPgPool(connection, {
      purpose: "app",
      overrides: { query_timeout: 300 },
    });
    const fastDb = drizzle(fastPool);
    const started = Date.now();
    let failure: unknown;
    try {
      await fastDb.execute(rawSql`select pg_sleep(5)`);
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeDefined();
    expect(failureChain(failure).join(" | ")).toMatch(/Query read timeout/i);
    expect(Date.now() - started).toBeLessThan(3000);
    const rows = await fastDb.execute(rawSql`select 1 as ok`);
    expect(Number(rows.rows[0]!.ok)).toBe(1);
    await fastPool.end();
  });

  it("uses the PrizeCard pg Pool options (max 10, 20s query timeout, 10s connect/idle)", () => {
    const options = pgPoolOptions(connection, { purpose: "app", env: { VERCEL: "1" } });
    expect(options).toMatchObject({
      max: 10,
      connectionTimeoutMillis: 10_000,
      query_timeout: 20_000,
      idleTimeoutMillis: 10_000,
      maxLifetimeSeconds: 1800,
      keepAlive: true,
    });
    expect(options).not.toHaveProperty("prepare");
  });

  it("runs a burst of 20 concurrent parameterized queries without hanging (#1135)", async () => {
    const started = Date.now();
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        db.execute(rawSql`select pg_sleep(0.05), ${index}::int as n`),
      ),
    );
    expect(results.map((result) => Number(result.rows[0]!.n))).toEqual(
      Array.from({ length: 20 }, (_, index) => index),
    );
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("keeps answering queries after timeout and burst tests", async () => {
    const rows = await db.execute(rawSql`select 1 as ok`);
    expect(Number(rows.rows[0]!.ok)).toBe(1);
  });
});
