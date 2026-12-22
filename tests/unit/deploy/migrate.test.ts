import { describe, expect, it } from "vitest";
import { runDbMigrate } from "../../../scripts/deploy/migrate";

const SESSION_URL =
  "postgresql://postgres.abcdefghijklmnop:supersecret@aws-1-sa-east-1.pooler.supabase.com:5432/postgres?sslmode=require";

function deps(overrides: Parameters<typeof runDbMigrate>[2] = {}) {
  const out: string[] = [];
  const err: string[] = [];
  return {
    deps: {
      write: (line: string) => out.push(line),
      writeError: (line: string) => err.push(line),
      ...overrides,
    },
    out,
    err,
  };
}

describe("db:migrate TLS and error logging (#1238)", () => {
  it("uses DIRECT_DATABASE_URL over DATABASE_URL and logs success", async () => {
    const calls: Array<[string, string]> = [];
    const {
      deps: d,
      out,
      err,
    } = deps({
      migrate: async (url, folder) => {
        calls.push([url, folder]);
      },
    });
    const code = await runDbMigrate(
      { DIRECT_DATABASE_URL: SESSION_URL, DATABASE_URL: "postgresql://other/db" },
      "/tmp/migrations",
      d,
    );
    expect(code).toBe(0);
    expect(calls).toEqual([[SESSION_URL, "/tmp/migrations"]]);
    expect(out).toEqual(["db:migrate: migrations applied"]);
    expect(err).toEqual([]);
  });

  it("logs a connection error without leaking the URL or password", async () => {
    const {
      deps: d,
      out,
      err,
    } = deps({
      migrate: async () => {
        throw new Error(
          `SELF_SIGNED_CERT_IN_CHAIN while connecting to ${SESSION_URL} password=supersecret\n    at stack`,
        );
      },
    });
    const code = await runDbMigrate({ DATABASE_URL: SESSION_URL }, "/tmp/migrations", d);
    expect(code).toBe(1);
    expect(out).toEqual([]);
    const text = err.join("\n");
    expect(text).toContain("db:migrate: migration failed");
    expect(text).toContain("SELF_SIGNED_CERT_IN_CHAIN");
    expect(text).not.toContain("supersecret");
    expect(text).not.toContain("postgresql://");
  });

  it("includes the underlying connection cause (drizzle wraps pg errors)", async () => {
    const { deps: d, err } = deps({
      migrate: async () => {
        const cause = new Error(`connect ECONNREFUSED ${SESSION_URL}`);
        throw new Error('Failed query: CREATE SCHEMA IF NOT EXISTS "drizzle"', { cause });
      },
    });
    const code = await runDbMigrate({ DATABASE_URL: SESSION_URL }, "/tmp/migrations", d);
    expect(code).toBe(1);
    const text = err.join("\n");
    expect(text).toContain("Failed query");
    expect(text).toContain("connect ECONNREFUSED");
    expect(text).not.toContain("supersecret");
    expect(text).not.toContain("postgresql://");
  });

  it("fails clearly when no database URL is configured", async () => {
    const { deps: d, err } = deps();
    const code = await runDbMigrate({}, "/tmp/migrations", d);
    expect(code).toBe(1);
    expect(err.join("\n")).toContain("DIRECT_DATABASE_URL or DATABASE_URL is not set");
  });
});
