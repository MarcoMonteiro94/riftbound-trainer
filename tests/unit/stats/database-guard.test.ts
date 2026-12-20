import { describe, expect, it } from "vitest";
import {
  assertStatsTestDatabase,
  isProductionDatabaseHost,
  isStatsLocalHost,
  optionalLocalStatsDatabase,
} from "../../support/stats-database";

describe("stats test database guard (#1049)", () => {
  it("accepts local loopback Postgres URLs only", () => {
    for (const url of [
      "postgresql://postgres:postgres@127.0.0.1:5432/postgres",
      "postgresql://postgres:postgres@127.0.0.1:55432/postgres",
      "postgres://postgres:postgres@localhost:5432/postgres",
      "postgresql://postgres:postgres@[::1]:5432/postgres",
    ]) {
      const checked = assertStatsTestDatabase(url, { NODE_ENV: "test" });
      expect(checked.url).toBe(url);
      expect(isStatsLocalHost(checked.host)).toBe(true);
    }
  });

  it("aborts for Supabase/production-looking hosts and non-local URLs", () => {
    for (const url of [
      "postgresql://postgres:secret@db.abcdefghijklmnop.supabase.co:5432/postgres",
      "postgresql://postgres.abcdefghijklmnop:secret@aws-1-sa-east-1.pooler.supabase.com:6543/postgres",
      "postgresql://postgres:secret@aws-1-sa-east-1.pooler.supabase.com:5432/postgres",
      "postgresql://postgres:secret@db.example.com:5432/postgres",
    ]) {
      expect(() => assertStatsTestDatabase(url, { NODE_ENV: "test" })).toThrow(/Refusing|local/i);
    }
    expect(isProductionDatabaseHost("db.project.supabase.co")).toBe(true);
    expect(isProductionDatabaseHost("aws-1-sa-east-1.pooler.supabase.com")).toBe(true);
  });

  it("aborts with NODE_ENV=production, missing, invalid or non-Postgres URLs", () => {
    expect(() =>
      assertStatsTestDatabase("postgresql://postgres:postgres@127.0.0.1:5432/postgres", {
        NODE_ENV: "production",
      }),
    ).toThrow(/NODE_ENV=production/);
    expect(() => assertStatsTestDatabase(undefined, { NODE_ENV: "test" })).toThrow(/DATABASE_URL/);
    expect(() => assertStatsTestDatabase("", { NODE_ENV: "test" })).toThrow(/DATABASE_URL/);
    expect(() => assertStatsTestDatabase("not a url", { NODE_ENV: "test" })).toThrow(/valid/);
    expect(() => assertStatsTestDatabase("https://example.com/db", { NODE_ENV: "test" })).toThrow(
      /postgres:\/\//,
    );
  });

  it("skips only when DATABASE_URL is missing but still aborts on a production URL", () => {
    expect(optionalLocalStatsDatabase({})).toBeNull();
    expect(optionalLocalStatsDatabase({ DATABASE_URL: "  " })).toBeNull();
    expect(
      optionalLocalStatsDatabase({
        DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:55432/postgres",
      }),
    ).toBe("postgresql://postgres:postgres@127.0.0.1:55432/postgres");
    expect(() =>
      optionalLocalStatsDatabase({
        DATABASE_URL:
          "postgresql://postgres:secret@aws-1-sa-east-1.pooler.supabase.com:6543/postgres",
        NODE_ENV: "test",
      }),
    ).toThrow(/Refusing/);
  });
});
