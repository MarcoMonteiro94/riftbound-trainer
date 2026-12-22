import type { Metadata } from "next";
import { canUseBetaFeatures } from "@/lib/auth/beta";
import { requirePageUser } from "@/lib/auth/guard";
import { BetaLocked } from "@/components/beta/BetaLocked";
import { getViewer } from "@/lib/auth/profile";
import { currentSeason } from "@/lib/leaderboard";
import { legendArt } from "@/lib/sim/cards/legend-art";
import { YouScreen } from "./you-screen";
import styles from "./you.module.css";

export const metadata: Metadata = { title: "You · Riftbound Trainer" };
export const dynamic = "force-dynamic";

/**
 * `/you` (#1101, #1311): o Cartão do jogador. Página sob sessão (#1042) e gate
 * beta (#1209); o nome sai do servidor e os dados são buscados no cliente nas
 * APIs `/api/me/*`, nunca com e-mail ou UUID.
 */
export default async function YouPage() {
  const user = await requirePageUser("/you");
  if (!canUseBetaFeatures(user)) {
    return (
      <main className={styles.page} data-testid="you-page">
        <BetaLocked feature="you" />
      </main>
    );
  }
  const viewer = await getViewer();
  const playerName =
    viewer?.profile?.displayName?.trim() ||
    viewer?.user.displayName?.trim() ||
    user.displayName?.trim() ||
    "Player";

  return (
    <main className={styles.page} data-testid="you-page">
      <YouScreen playerName={playerName} currentSeason={currentSeason()} art={legendArt()} />
    </main>
  );
}
