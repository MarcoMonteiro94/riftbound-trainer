import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  options: [] as unknown[],
  query: vi.fn(),
  end: vi.fn(),
}));

vi.mock("pg", () => ({
  Pool: class FakePool {
    constructor(options: unknown) {
      mocks.options.push(options);
    }
    on() {}
    query = mocks.query;
    end = mocks.end;
  },
}));

const { readAppliedMigrationsFromDatabase } = await import("../../../scripts/deploy/check-deploy");

const SESSION_URL =
  "postgresql://postgres.abcdefghijklmnop:secret@aws-1-sa-east-1.pooler.supabase.com:5432/postgres?sslmode=require";
const LOCAL_URL = "postgresql://postgres:postgres@127.0.0.1:5432/postgres";

beforeEach(() => {
  mocks.options.length = 0;
  mocks.query.mockReset();
  mocks.end.mockReset();
  mocks.end.mockResolvedValue(undefined);
  mocks.query.mockResolvedValue({ rows: [{ created_at: "1" }, { created_at: 2 }] });
});

describe("deploy:check database TLS (#1238)", () => {
  it("connects to the documented Supabase session pooler with app TLS policy", async () => {
    await expect(readAppliedMigrationsFromDatabase(SESSION_URL)).resolves.toEqual([1, 2]);
    const options = mocks.options[0] as Record<string, unknown>;
    expect(options).toMatchObject({
      max: 1,
      query_timeout: 20_000,
      ssl: { rejectUnauthorized: false },
    });
    const connection = new URL(String(options.connectionString));
    expect(connection.hostname).toBe("aws-1-sa-east-1.pooler.supabase.com");
    expect(connection.port).toBe("5432");
    expect(connection.searchParams.get("sslmode")).toBeNull();
    expect(mocks.end).toHaveBeenCalledTimes(1);
  });

  it("keeps local Postgres without TLS", async () => {
    await readAppliedMigrationsFromDatabase(LOCAL_URL);
    const options = mocks.options[0] as Record<string, unknown>;
    expect(options).not.toHaveProperty("ssl");
    expect(options.connectionString).toBe(LOCAL_URL);
  });
});
