import { afterEach, describe, expect, it, vi } from "vitest";
import {
  LeaderboardApiError,
  fetchLeaderboard,
  isAbortError,
  leaderboardApiUrl,
  leaderboardPayloadSchema,
} from "@/app/leaderboard/leaderboard-data";
import { LEADERBOARD_PAYLOAD } from "./stats-payloads";
import { jsonResponse } from "./you-fixtures";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("leaderboard client URLs and API contract (#1133)", () => {
  it("builds the authenticated leaderboard URL with the selected season and limit", () => {
    expect(leaderboardApiUrl({ season: "2026-12", limit: 50 })).toBe(
      "/api/leaderboard?season=2026-12&limit=50",
    );
    expect(leaderboardApiUrl({ season: "2025-11", limit: 25 })).toBe(
      "/api/leaderboard?season=2025-11&limit=25",
    );
  });

  it("fetches with session credentials and no-store, and drops fields outside the contract", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        ...LEADERBOARD_PAYLOAD,
        email: "player@riftbound.test",
        accountId: "11111111-1111-4111-8111-111111111111",
        entries: LEADERBOARD_PAYLOAD.entries.map((entry, index) => ({
          ...entry,
          accountId: `22222222-2222-4222-822${index}-222222222222`,
        })),
        me: {
          ...LEADERBOARD_PAYLOAD.me,
          email: "player@riftbound.test",
          accountId: "11111111-1111-4111-8111-111111111111",
        },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const signal = new AbortController().signal;
    const payload = await fetchLeaderboard({ season: "2026-12", limit: 50 }, signal);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/leaderboard?season=2026-12&limit=50",
      expect.objectContaining({
        credentials: "same-origin",
        cache: "no-store",
        headers: { Accept: "application/json" },
        signal,
      }),
    );
    expect(payload).toEqual(LEADERBOARD_PAYLOAD);
    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain("player@riftbound.test");
    expect(serialized).not.toContain("11111111-1111-4111-8111");
    expect(serialized).not.toContain("22222222-2222-4222-8222");
  });

  it("surfaces non-2xx status and malformed payloads as LeaderboardApiError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse({ error: "internal_error" }, 500)),
    );
    await expect(fetchLeaderboard({ season: "2026-12", limit: 50 })).rejects.toMatchObject({
      name: "LeaderboardApiError",
      status: 500,
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          ...LEADERBOARD_PAYLOAD,
          entries: [{ ...LEADERBOARD_PAYLOAD.entries[0], rank: 0 }],
        }),
      ),
    );
    await expect(fetchLeaderboard({ season: "2026-12", limit: 50 })).rejects.toBeInstanceOf(
      LeaderboardApiError,
    );
  });

  it("rejects an invalid season in the payload", () => {
    expect(
      leaderboardPayloadSchema.safeParse({ ...LEADERBOARD_PAYLOAD, season: "2026-13" }).success,
    ).toBe(false);
  });

  it("accepts the #1299 legend/lastMatchAt, players and ahead fields", () => {
    const parsed = leaderboardPayloadSchema.safeParse({
      ...LEADERBOARD_PAYLOAD,
      entries: [
        {
          ...LEADERBOARD_PAYLOAD.entries[0],
          legend: null,
          lastMatchAt: null,
        },
      ],
      me: {
        ...LEADERBOARD_PAYLOAD.me,
        legend: "Ahri",
        lastMatchAt: "2026-12-10T12:00:00Z",
      },
      players: 501,
      ahead: LEADERBOARD_PAYLOAD.entries[0],
    });
    expect(parsed.success).toBe(true);

    const badLastMatch = leaderboardPayloadSchema.safeParse({
      ...LEADERBOARD_PAYLOAD,
      entries: [{ ...LEADERBOARD_PAYLOAD.entries[0], lastMatchAt: "2026-12-10" }],
    });
    expect(badLastMatch.success).toBe(false);

    const badPlayers = leaderboardPayloadSchema.safeParse({
      ...LEADERBOARD_PAYLOAD,
      players: -1,
    });
    expect(badPlayers.success).toBe(false);

    const badAhead = leaderboardPayloadSchema.safeParse({
      ...LEADERBOARD_PAYLOAD,
      ahead: { ...LEADERBOARD_PAYLOAD.entries[0], rank: 0 },
    });
    expect(badAhead.success).toBe(false);
  });

  it("recognizes AbortError from DOMException and plain objects", () => {
    expect(isAbortError(new DOMException("aborted", "AbortError"))).toBe(true);
    expect(isAbortError({ name: "AbortError" })).toBe(true);
    expect(isAbortError(new Error("boom"))).toBe(false);
  });
});
