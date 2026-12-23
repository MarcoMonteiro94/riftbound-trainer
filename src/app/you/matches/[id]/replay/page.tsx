import type { Metadata } from "next";
import { BetaLocked } from "@/components/beta/BetaLocked";
import { canUseBetaFeatures } from "@/lib/auth/beta";
import { requirePageUser } from "@/lib/auth/guard";
import { ReplayScreen } from "@/app/replay/replay-screen";
import { matchDetailPath } from "../../../you-data";
import styles from "../../../you.module.css";

export const metadata: Metadata = { title: "Replay · Riftbound Trainer" };
export const dynamic = "force-dynamic";

/**
 * `/you/matches/[id]/replay` (#1424): sessão e acesso beta como o detalhe; a
 * API é quem decide se a conta jogou a partida.
 */
export default async function OnlineReplayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requirePageUser(`${matchDetailPath(id)}/replay`);
  if (!canUseBetaFeatures(user)) {
    return (
      <main className={styles.page}>
        <BetaLocked feature="you" />
      </main>
    );
  }
  return <ReplayScreen source={{ kind: "online", matchId: id }} backHref="/you" />;
}
