import type { Metadata } from "next";
import { canUseBetaFeatures } from "@/lib/auth/beta";
import { requirePageUser } from "@/lib/auth/guard";
import { BetaLocked } from "@/components/beta/BetaLocked";
import { currentSeason, parseLeaderboardQueryParams } from "@/lib/leaderboard";
import { firstSearchParam } from "@/lib/search-params";
import styles from "./leaderboard.module.css";
import { LeaderboardScreen } from "./leaderboard-screen";
import { LeaderboardInvalidSeason } from "./leaderboard-view";

export const metadata: Metadata = { title: "Leaderboard · Riftbound Trainer" };
export const dynamic = "force-dynamic";

/**
 * `/leaderboard` (S4, #1048; #1133): página protegida pela sessão (#1042),
 * sem leitura DB no SSR. A temporada da URL é validada aqui e a tela cliente
 * busca o ranking público na API autenticada `/api/leaderboard` (mesmo padrão
 * de `/you`), evitando o deadline SSR de 4 s em produção.
 */
export default async function LeaderboardPage({
  searchParams,
}: {
  searchParams: Promise<{
    season?: string | string[] | undefined;
    limit?: string | string[] | undefined;
  }>;
}) {
  const user = await requirePageUser("/leaderboard");
  if (!canUseBetaFeatures(user)) {
    return (
      <main className={styles.page} data-testid="leaderboard-page">
        <BetaLocked feature="leaderboard" />
      </main>
    );
  }

  const params = await searchParams;
  const parsed = parseLeaderboardQueryParams({
    get: (name) => firstSearchParam(params[name as keyof typeof params]),
  });
  const current = currentSeason();
  if (!parsed.ok) {
    return (
      <main className={styles.page} data-testid="leaderboard-page">
        <LeaderboardInvalidSeason message={parsed.error} currentSeason={current} />
      </main>
    );
  }

  return (
    <main className={styles.page} data-testid="leaderboard-page">
      <LeaderboardScreen filters={{ season: parsed.value.season, limit: parsed.value.limit }} />
    </main>
  );
}
