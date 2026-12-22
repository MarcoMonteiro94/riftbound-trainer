import type { Metadata } from "next";
import { BetaLocked } from "@/components/beta/BetaLocked";
import { canUseBetaFeatures } from "@/lib/auth/beta";
import { requirePageUser } from "@/lib/auth/guard";
import { currentSeason } from "@/lib/leaderboard";
import { getCardCatalog } from "@/lib/sim/cards";
import { LeaderboardScreen } from "./leaderboard-screen";
import type { LegendArt } from "./leaderboard-view";
import styles from "./leaderboard.module.css";

export const metadata: Metadata = { title: "Leaderboard · Riftbound Trainer" };
export const dynamic = "force-dynamic";

/** Só a arte das Legends vai para o cliente, não o catálogo inteiro. */
function legendArt(): LegendArt {
  return Object.fromEntries(
    getCardCatalog()
      .filter((card) => card.type === "legend")
      .flatMap((card) => (card.imageUrl ? [[card.name, card.imageUrl]] : [])),
  );
}

/**
 * `/leaderboard` (S4, #1048; #1133; #1300): página protegida pela sessão
 * (#1042) e pelo gate beta (#1209), sem leitura DB no SSR. A tela cliente lê a
 * temporada e a Legend da URL e busca o ranking em `/api/leaderboard`.
 */
export default async function LeaderboardPage() {
  const user = await requirePageUser("/leaderboard");
  return (
    <main className={styles.page} data-testid="leaderboard-page">
      {canUseBetaFeatures(user) ? (
        <LeaderboardScreen currentSeason={currentSeason()} art={legendArt()} />
      ) : (
        <BetaLocked feature="leaderboard" />
      )}
    </main>
  );
}
