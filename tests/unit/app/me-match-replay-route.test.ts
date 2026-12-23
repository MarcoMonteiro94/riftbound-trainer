import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
const getSessionUser = vi.fn();
vi.mock("@/lib/auth/server", () => ({ getSessionUser: () => getSessionUser() }));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
const getMatchReplay = vi.fn();
vi.mock("@/lib/db/match-replays", () => ({
  getMatchReplay: (...args: unknown[]) => getMatchReplay(...args),
}));

const { GET } = await import("@/app/api/me/matches/[id]/replay/route");

const MATCH_ID = "10000000-0000-4000-8000-000000000001";
const VIEWER = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "viewer@riftbound.gg",
  displayName: "Viewer",
  createdAt: "2026-01-01T00:00:00.000Z",
};

const get = (id = MATCH_ID) =>
  GET(new Request(`http://localhost/api/me/matches/${id}/replay`), {
    params: Promise.resolve({ id }),
  });

beforeEach(() => {
  getSessionUser.mockReset().mockResolvedValue(VIEWER);
  getMatchReplay.mockReset().mockResolvedValue(null);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /api/me/matches/[id]/replay (#1364)", () => {
  it("answers 401 without a session", async () => {
    getSessionUser.mockResolvedValue(null);
    expect((await get()).status).toBe(401);
    expect(getMatchReplay).not.toHaveBeenCalled();
  });

  it("answers the same 404 for a malformed id and a match the reader cannot see", async () => {
    const malformed = await get("nope");
    const hidden = await get();
    expect(malformed.status).toBe(404);
    expect(hidden.status).toBe(404);
    expect(await hidden.json()).toEqual(await malformed.json());
  });

  it("reads as the session account, admin only for ADMIN_EMAILS", async () => {
    getMatchReplay.mockResolvedValue({ matchId: MATCH_ID });
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(getMatchReplay).toHaveBeenLastCalledWith(
      {},
      { matchId: MATCH_ID, accountId: VIEWER.id, admin: false },
    );
    vi.stubEnv("ADMIN_EMAILS", VIEWER.email);
    await get();
    expect(getMatchReplay.mock.lastCall?.[1]).toMatchObject({ admin: true });
  });
});
