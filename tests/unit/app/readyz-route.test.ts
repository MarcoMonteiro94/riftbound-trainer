import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ execute: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ getDb: () => ({ execute: mocks.execute }) }));

const { GET } = await import("@/app/readyz/route");

beforeEach(() => {
  mocks.execute.mockReset();
});

describe("GET /readyz", () => {
  it("returns 200 JSON when the database answers select 1", async () => {
    mocks.execute.mockResolvedValue([{ ok: 1 }]);
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, ready: true });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("returns a short 503 JSON without leaking driver errors when the database fails", async () => {
    mocks.execute.mockRejectedValue(
      new Error("connect failed postgresql://user:supersecret@host/db"),
    );
    const response = await GET();
    expect(response.status).toBe(503);
    const body = await response.text();
    expect(JSON.parse(body)).toEqual({ ok: false, ready: false });
    expect(body).not.toContain("supersecret");
    expect(body).not.toContain("postgresql");
  });
});
