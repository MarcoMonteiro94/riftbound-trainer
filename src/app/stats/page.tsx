import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { getGlobalStats } from "@/lib/db/global-stats";
import { readWithDeadline } from "@/lib/db/read";
import { parseGlobalStatsQueryParams, type GlobalStatsPayload } from "@/lib/stats/global";
import styles from "./stats.module.css";
import { StatsInvalidFilters, StatsView } from "./stats-view";

export const metadata: Metadata = { title: "Global stats · Riftbound Trainer" };
export const dynamic = "force-dynamic";

/** `/stats` (S8, #1102): visão global RSC, protegida pela sessão (#1042). */
export default async function StatsPage({
  searchParams,
}: {
  searchParams: Promise<{
    period?: string | string[] | undefined;
    mode?: string | string[] | undefined;
    season?: string | string[] | undefined;
  }>;
}) {
  await requirePageUser("/stats");

  const params = await searchParams;
  const read = (name: string): string | null => {
    const value = params[name as keyof typeof params];
    return typeof value === "string" ? value : null;
  };
  const parsed = parseGlobalStatsQueryParams({ get: read });
  if (!parsed.ok) {
    return (
      <main className={styles.page} data-testid="stats-page">
        <StatsInvalidFilters message={parsed.error} />
      </main>
    );
  }

  let data: GlobalStatsPayload;
  try {
    data = await readWithDeadline(() => getGlobalStats(getDb(), parsed.value), {
      label: "Global stats",
    });
  } catch (error) {
    console.error("global_stats_query_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    throw error;
  }

  return (
    <main className={styles.page} data-testid="stats-page">
      <StatsView data={data} />
    </main>
  );
}
