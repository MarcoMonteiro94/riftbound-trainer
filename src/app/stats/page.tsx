import type { Metadata } from "next";
import { canUseBetaFeatures } from "@/lib/auth/beta";
import { requirePageUser } from "@/lib/auth/guard";
import { BetaLocked } from "@/components/beta/BetaLocked";
import { firstSearchParam } from "@/lib/search-params";
import { filtersSearch, parseMetaStatsQueryParams } from "./stats-data";
import styles from "./stats.module.css";
import { StatsScreen } from "./stats-screen";
import { StatsInvalidFilters } from "./stats-view";

export const metadata: Metadata = { title: "Meta stats · Riftbound Trainer" };
export const dynamic = "force-dynamic";

/**
 * `/stats` (meta stats, #1290): página protegida pela sessão (#1042) e pelo
 * gate beta (#1209), sem leitura DB no SSR. Valida os filtros da URL
 * (tab/mode/period/season/legend) e entrega a tela cliente que busca
 * `/api/stats/meta` e `/api/stats/meta/legend` com cache curto.
 */
export default async function StatsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePageUser("/stats");
  if (!canUseBetaFeatures(user)) {
    return (
      <main className={styles.page} data-testid="stats-page">
        <BetaLocked feature="stats" />
      </main>
    );
  }

  const params = await searchParams;
  const read = (name: string): string | null => firstSearchParam(params[name]);
  const parsed = parseMetaStatsQueryParams({ get: read });
  if (!parsed.ok) {
    return (
      <main className={styles.page} data-testid="stats-page">
        <StatsInvalidFilters message={parsed.error} />
      </main>
    );
  }

  return (
    <main className={styles.page} data-testid="stats-page">
      <StatsScreen key={filtersSearch(parsed.value)} filters={parsed.value} />
    </main>
  );
}
