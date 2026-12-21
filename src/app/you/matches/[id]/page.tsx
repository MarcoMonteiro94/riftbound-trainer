import type { Metadata } from "next";
import { canUseBetaFeatures } from "@/lib/auth/beta";
import { requirePageUser } from "@/lib/auth/guard";
import { BetaLocked } from "@/components/beta/BetaLocked";
import { matchDetailPath } from "../../you-data";
import { YouMatchDetail } from "./you-match-detail";
import styles from "../../you.module.css";

export const metadata: Metadata = { title: "Match detail · Riftbound Trainer" };
export const dynamic = "force-dynamic";

/**
 * `/you/matches/[id]` (S7, #1101): detalhe participante-only. A autorização
 * fica na API S6 (404 para partida alheia/inexistente); a página só existe
 * atrás da sessão (#1042).
 */
export default async function YouMatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requirePageUser(matchDetailPath(id));
  if (!canUseBetaFeatures(user)) {
    return (
      <main className={styles.page} data-testid="you-match-page">
        <BetaLocked feature="you" />
      </main>
    );
  }
  return (
    <main className={styles.page} data-testid="you-match-page">
      <YouMatchDetail matchId={id} />
    </main>
  );
}
