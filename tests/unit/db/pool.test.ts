import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  attachDatabasePool: vi.fn(),
  poolOn: vi.fn(),
  consoleError: vi.fn(),
  options: [] as unknown[],
}));

vi.mock("@vercel/functions", () => ({ attachDatabasePool: mocks.attachDatabasePool }));

vi.mock("pg", () => ({
  Pool: class FakePool {
    constructor(options: unknown) {
      mocks.options.push(options);
    }
    on(event: string, listener: (error: Error) => void) {
      mocks.poolOn(event, listener);
    }
  },
}));

const { createPgPool } = await import("@/lib/db/pool");

const POOLER_URL =
  "postgresql://postgres.abcdefghijklmnop:secret@aws-1-sa-east-1.pooler.supabase.com:5432/postgres?sslmode=require";

beforeEach(() => {
  mocks.attachDatabasePool.mockReset();
  mocks.poolOn.mockReset();
  mocks.consoleError.mockReset();
  mocks.options.length = 0;
  vi.spyOn(console, "error").mockImplementation(mocks.consoleError);
});

describe("createPgPool", () => {
  it("builds the pg Pool from the shared options and attaches it to the serverless lifecycle", () => {
    createPgPool(POOLER_URL, { purpose: "app" });
    expect(mocks.options[0]).toMatchObject({
      max: 10,
      connectionTimeoutMillis: 10_000,
      query_timeout: 20_000,
      idleTimeoutMillis: 10_000,
      maxLifetimeSeconds: 1800,
      keepAlive: true,
      ssl: { rejectUnauthorized: false },
    });
    expect(mocks.attachDatabasePool).toHaveBeenCalledTimes(1);
    expect(mocks.attachDatabasePool.mock.calls[0]![0]).toBeInstanceOf(Object);
  });

  it("applies per-pool overrides and logs idle connection errors without crashing", () => {
    createPgPool("postgresql://postgres:postgres@127.0.0.1:55422/postgres", {
      purpose: "online",
      overrides: { query_timeout: 250 },
    });
    expect(mocks.options[0]).toMatchObject({ max: 10, query_timeout: 250 });
    expect(mocks.options[0]).not.toHaveProperty("ssl");
    expect(mocks.poolOn).toHaveBeenCalledWith("error", expect.any(Function));
    const listener = mocks.poolOn.mock.calls[0]![1] as (error: Error) => void;
    listener(new Error("Connection terminated unexpectedly"));
    expect(mocks.consoleError).toHaveBeenCalledWith(
      "[db] idle connection error:",
      "Connection terminated unexpectedly",
    );
  });
});
