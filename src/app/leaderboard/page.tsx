import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { getRankedLeaderboard } from "@/lib/db/leaderboard";
import { readWithDeadline } from "@/lib/db/read";
import {
  currentSeason,
  parseLeaderboardQueryParams,
  type LeaderboardPayload,
} from "@/lib/leaderboard";
import styles from "./leaderboard.module.css";
import { LeaderboardInvalidSeason, LeaderboardView } from "./leaderboard-view";

export const metadata: Metadata = { title: "Leaderboard · Riftbound Trainer" };
export const dynamic = "force-dynamic";

/** `/leaderboard` (S4, #1048): Ranked ladder RSC, protected by the session (#1042). */
export default async function LeaderboardPage({
  searchParams,
}: {
  searchParams: Promise<{ season?: string | string[] | undefined }>;
}) {
  const user = await requirePageUser("/leaderboard");

  const params = await searchParams;
  const rawSeason = typeof params.season === "string" ? params.season : null;
  const parsed = parseLeaderboardQueryParams({
    get: (name) => (name === "season" ? rawSeason : null),
  });
  const current = currentSeason();
  if (!parsed.ok) {
    return (
      <main className={styles.page} data-testid="leaderboard-page">
        <LeaderboardInvalidSeason message={parsed.error} currentSeason={current} />
      </main>
    );
  }

  let data: LeaderboardPayload;
  try {
    data = await readWithDeadline(
      () =>
        getRankedLeaderboard(getDb(), {
          season: parsed.value.season,
          currentSeason: current,
          limit: parsed.value.limit,
          viewerAccountId: user.id,
        }),
      { label: "Leaderboard" },
    );
  } catch (error) {
    console.error("leaderboard_query_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    throw error;
  }

  return (
    <main className={styles.page} data-testid="leaderboard-page">
      <LeaderboardView data={data} />
    </main>
  );
}
