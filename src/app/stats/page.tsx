import type { Metadata } from "next";
import { canUseBetaFeatures } from "@/lib/auth/beta";
import { requirePageUser } from "@/lib/auth/guard";
import { BetaLocked } from "@/components/beta/BetaLocked";
import { firstSearchParam } from "@/lib/search-params";
import { parseGlobalStatsQueryParams } from "@/lib/stats/global";
import styles from "./stats.module.css";
import { StatsScreen } from "./stats-screen";
import { StatsInvalidFilters } from "./stats-view";

export const metadata: Metadata = { title: "Global stats · Riftbound Trainer" };
export const dynamic = "force-dynamic";

/**
 * `/stats` (S8, #1102; #1133): página protegida pela sessão (#1042), sem
 * leitura DB no SSR. Os filtros da URL são validados aqui e a tela cliente
 * busca os agregados públicos na API autenticada `/api/stats/global` (mesmo
 * padrão de `/you`), evitando o deadline SSR de 4 s em produção.
 */
export default async function StatsPage({
  searchParams,
}: {
  searchParams: Promise<{
    period?: string | string[] | undefined;
    mode?: string | string[] | undefined;
    season?: string | string[] | undefined;
  }>;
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
  const read = (name: string): string | null =>
    firstSearchParam(params[name as keyof typeof params]);
  const parsed = parseGlobalStatsQueryParams({ get: read });
  if (!parsed.ok) {
    return (
      <main className={styles.page} data-testid="stats-page">
        <StatsInvalidFilters message={parsed.error} />
      </main>
    );
  }

  return (
    <main className={styles.page} data-testid="stats-page">
      <StatsScreen
        filters={{
          period: parsed.value.period,
          mode: parsed.value.mode,
          season: parsed.value.season,
        }}
      />
    </main>
  );
}
