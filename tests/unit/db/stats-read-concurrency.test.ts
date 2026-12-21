import { describe, expect, it } from "vitest";
import { getGlobalStats } from "@/lib/db/global-stats";
import type { GlobalStatsDb } from "@/lib/db/global-stats";
import { getRankedLeaderboard } from "@/lib/db/leaderboard";
import type { LeaderboardDb } from "@/lib/db/leaderboard";
import { getUserStats } from "@/lib/db/user-stats";
import type { UserStatsDb } from "@/lib/db/user-stats";

/**
 * Fake Drizzle-like client whose reads resolve on a timers queue and record the
 * maximum number of overlapping reads. The app serverless pool uses `max: 1`
 * (#1066), so starting several reads at once queues them behind the single
 * connection while postgres.js `query_timeout` timers tick (#1109).
 */
function serialDbProbe() {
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
      }, 1);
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
      execute: () => run(),
    },
    stats: () => ({ active, maxActive, executed }),
  };
}

const NOW_SEASON = "2026-12";

describe("stats repositories keep one read in flight on a single-connection client (#1109)", () => {
  it("serializes the seven getGlobalStats aggregate queries", async () => {
    const probe = serialDbProbe();
    const payload = await getGlobalStats(probe.db as unknown as GlobalStatsDb, {
      period: "all",
      season: null,
      mode: "all",
      startMs: null,
      endMs: null,
      currentSeason: NOW_SEASON,
      rankedSeason: NOW_SEASON,
    });
    expect(probe.stats()).toEqual({ active: 0, maxActive: 1, executed: 7 });
    expect(payload.totals.matches).toBe(0);
    expect(payload.rankedDistribution).not.toBeNull();
  });

  it("skips the ranked distribution query for casual-only global stats", async () => {
    const probe = serialDbProbe();
    const payload = await getGlobalStats(probe.db as unknown as GlobalStatsDb, {
      period: "all",
      season: null,
      mode: "casual",
      startMs: null,
      endMs: null,
      currentSeason: NOW_SEASON,
      rankedSeason: NOW_SEASON,
    });
    expect(probe.stats()).toEqual({ active: 0, maxActive: 1, executed: 6 });
    expect(payload.rankedDistribution).toBeNull();
  });

  it("serializes the ranked leaderboard top rows, seasons and viewer rank reads", async () => {
    const probe = serialDbProbe();
    const payload = await getRankedLeaderboard(probe.db as unknown as LeaderboardDb, {
      season: NOW_SEASON,
      currentSeason: NOW_SEASON,
      limit: 50,
      viewerAccountId: "11111111-1111-4111-8111-111111111111",
    });
    expect(probe.stats()).toEqual({ active: 0, maxActive: 1, executed: 4 });
    expect(payload.entries).toEqual([]);
    expect(payload.seasons).toEqual([NOW_SEASON]);
    expect(payload.me).toBeNull();
  });

  it("serializes the user history and ranked standing reads", async () => {
    const probe = serialDbProbe();
    const payload = await getUserStats(probe.db as unknown as UserStatsDb, {
      accountId: "11111111-1111-4111-8111-111111111111",
      season: NOW_SEASON,
    });
    expect(probe.stats()).toEqual({ active: 0, maxActive: 1, executed: 2 });
    expect(payload.games).toBe(0);
    expect(payload.ranked).toBeNull();
  });
});
