import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { sql as rawSql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { databaseUrlFor, postgresClientOptions } from "@/lib/db/connection";
import { readSequential } from "@/lib/db/read";

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("DATABASE_URL is not set: `pnpm test:db` needs a Postgres (see .env.example)");
}

const connection = databaseUrlFor(process.env, "app") ?? url;
const sql = postgres(
  connection,
  postgresClientOptions(connection, { purpose: "app", env: { VERCEL: "1" } }),
);
const db = drizzle(sql);

afterAll(async () => {
  await sql.end();
});

describe("database connection helper against a real Postgres", () => {
  it("aborts a hung query with QUERY_TIMEOUT and recovers on the next query", async () => {
    const started = Date.now();
    let failure: unknown;
    try {
      await db.execute(rawSql`select pg_sleep(10)`);
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeDefined();
    const cause = (failure as { cause?: { code?: string } }).cause;
    expect(cause?.code).toBe("QUERY_TIMEOUT");
    expect(Date.now() - started).toBeLessThan(5000);
    const rows = await db.execute(rawSql`select 1 as ok`);
    expect(Number(rows[0]!.ok)).toBe(1);
  });

  it("works with the serverless-style options (prepare:false, max:1) and SSL detection", async () => {
    const info = postgresClientOptions(connection, { purpose: "app", env: { VERCEL: "1" } });
    expect(info.prepare).toBe(false);
    expect(info.max).toBe(1);
    const rows = await db.execute(rawSql`select 1 as ok`);
    expect(Number(rows[0]!.ok)).toBe(1);
  });

  it("serializes reads on the serverless max:1 client without queue timeouts (#1109)", async () => {
    const reads = Array.from(
      { length: 6 },
      (_, index) => () => db.execute(rawSql`select pg_sleep(0.45), ${index}::int as n`),
    );
    const results = await readSequential(reads);
    expect(results.map((rows) => Number(rows[0]!.n))).toEqual([0, 1, 2, 3, 4, 5]);
  });
});
