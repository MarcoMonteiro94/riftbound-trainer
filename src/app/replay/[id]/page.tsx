import type { Metadata } from "next";
import { BetaLocked } from "@/components/beta/BetaLocked";
import { canUseBetaFeatures } from "@/lib/auth/beta";
import { requirePageUser } from "@/lib/auth/guard";
import { ReplayScreen } from "@/app/replay/replay-screen";
import styles from "@/app/you/you.module.css";

export const metadata: Metadata = { title: "Replay · Riftbound Trainer" };
export const dynamic = "force-dynamic";

/**
 * `/replay/[id]` (#1471): o replay compartilhado por link. Sessão e acesso beta
 * como o do perfil; `?from=` é o assento de quem compartilhou.
 */
export default async function SharedReplayPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string | string[] }>;
}) {
  const { id } = await params;
  const { from } = await searchParams;
  const seat = from === "p1" || from === "p2" ? from : undefined;
  const path = `/replay/${encodeURIComponent(id)}`;
  const user = await requirePageUser(seat ? `${path}?from=${seat}` : path);
  if (!canUseBetaFeatures(user)) {
    return (
      <main className={styles.page}>
        <BetaLocked feature="you" />
      </main>
    );
  }
  return <ReplayScreen source={{ kind: "online", matchId: id, from: seat }} backHref="/" />;
}
