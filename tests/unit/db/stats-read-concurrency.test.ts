import { describe, expect, it } from "vitest";
import { getGlobalStats } from "@/lib/db/global-stats";
import type { GlobalStatsDb } from "@/lib/db/global-stats";
import { getRankedLeaderboard } from "@/lib/db/leaderboard";
import type { LeaderboardDb } from "@/lib/db/leaderboard";
import { readWithDeadline } from "@/lib/db/read";
import { getUserStats } from "@/lib/db/user-stats";
import type { UserStatsDb } from "@/lib/db/user-stats";

/**
 * Fake Drizzle-like client whose reads resolve on a timers queue and record the
 * maximum number of overlapping reads. The app pool is now `pg` max 10 (#1135),
 * so stats/leaderboard still run in one round trip (#1111) and the user
 * history + ranked standing reads run in parallel instead of queueing.
 */
function serialDbProbe(delayMs = 1) {
  let active = 0;
  let maxActive = 0;
  let executed = 0;
  const run = (): Promise<readonly unknown[]> => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    executed += 1;
    return new Promise((resolve) => {
      setTimeout(() => {
        active -= 1;
        resolve([]);
      }, delayMs);
    });
  };
  const builder = (): unknown => {
    const proxy: unknown = new Proxy(
      {},
      {
        get(_target, prop) {
          if (prop === "then") {
            return (
              onFulfilled: (value: unknown) => unknown,
              onRejected?: (reason: unknown) => unknown,
            ) => run().then(onFulfilled, onRejected);
          }
          if (prop === "catch") {
            return (onRejected: (reason: unknown) => unknown) => run().catch(onRejected);
          }
          if (prop === "finally") {
            return (onFinally: () => void) => run().finally(onFinally);
          }
          return function () {
            return proxy;
          };
        },
      },
    );
    return proxy;
  };
  return {
    db: {
      select: () => builder(),
      selectDistinct: () => builder(),
      execute: () => run().then((rows) => ({ rows })),
    },
    stats: () => ({ active, maxActive, executed }),
  };
}

const NOW_SEASON = "2026-12";

const GLOBAL_QUERY = {
  period: "all",
  season: null,
  mode: "all",
  startMs: null,
  endMs: null,
  currentSeason: NOW_SEASON,
  rankedSeason: NOW_SEASON,
} as const;

const LEADERBOARD_INPUT = {
  season: NOW_SEASON,
  currentSeason: NOW_SEASON,
  limit: 50,
  viewerAccountId: "11111111-1111-4111-8111-111111111111",
} as const;

describe("stats repositories stay in budget on the pg pool (#1111/#1135)", () => {
  it("keeps getGlobalStats in one round trip", async () => {
    const probe = serialDbProbe();
    const payload = await getGlobalStats(probe.db as unknown as GlobalStatsDb, GLOBAL_QUERY);
    expect(probe.stats()).toEqual({ active: 0, maxActive: 1, executed: 1 });
    expect(payload.totals.matches).toBe(0);
    expect(payload.rankedDistribution).not.toBeNull();
  });

  it("keeps casual-only getGlobalStats in one round trip and omits the ranked distribution", async () => {
    const probe = serialDbProbe();
    const payload = await getGlobalStats(probe.db as unknown as GlobalStatsDb, {
      ...GLOBAL_QUERY,
      mode: "casual",
    });
    expect(probe.stats()).toEqual({ active: 0, maxActive: 1, executed: 1 });
    expect(payload.rankedDistribution).toBeNull();
  });

  it("keeps getRankedLeaderboard in one round trip", async () => {
    const probe = serialDbProbe();
    const payload = await getRankedLeaderboard(
      probe.db as unknown as LeaderboardDb,
      LEADERBOARD_INPUT,
    );
    expect(probe.stats()).toEqual({ active: 0, maxActive: 1, executed: 1 });
    expect(payload.entries).toEqual([]);
    expect(payload.seasons).toEqual([NOW_SEASON]);
    expect(payload.me).toBeNull();
  });

  it("renders both SSR repositories inside the read deadline even with slow round trips", async () => {
    // 7 sequential 110ms round trips (770ms) or 4 x 190ms (760ms) would miss the
    // 700ms simulated deadline; the single round trip still has ample margin.
    const globalProbe = serialDbProbe(110);
    await expect(
      readWithDeadline(
        () => getGlobalStats(globalProbe.db as unknown as GlobalStatsDb, GLOBAL_QUERY),
        { timeoutMs: 700, retryDelayMs: 1, label: "Global stats" },
      ),
    ).resolves.toMatchObject({ period: "all" });
    expect(globalProbe.stats().executed).toBe(1);

    const leaderboardProbe = serialDbProbe(190);
    await expect(
      readWithDeadline(
        () =>
          getRankedLeaderboard(leaderboardProbe.db as unknown as LeaderboardDb, LEADERBOARD_INPUT),
        { timeoutMs: 700, retryDelayMs: 1, label: "Leaderboard" },
      ),
    ).resolves.toMatchObject({ season: NOW_SEASON });
    expect(leaderboardProbe.stats().executed).toBe(1);
  });

  it("keeps the user stats reads in at most 3 queries with the ladder/points pair in parallel", async () => {
    const probe = serialDbProbe();
    const payload = await getUserStats(probe.db as unknown as UserStatsDb, {
      accountId: "11111111-1111-4111-8111-111111111111",
      mode: "all",
      season: NOW_SEASON,
      currentSeason: NOW_SEASON,
    });
    expect(probe.stats()).toEqual({ active: 0, maxActive: 2, executed: 3 });
    expect(payload.totals.games).toBe(0);
    expect(payload.ranked).toBeNull();
    expect(payload.season).toBe(NOW_SEASON);
  });
});
