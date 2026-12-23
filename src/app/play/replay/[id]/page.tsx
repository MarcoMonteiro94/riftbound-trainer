import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/guard";
import { ReplayScreen } from "@/app/replay/replay-screen";

export const metadata: Metadata = { title: "Replay · Riftbound Trainer" };
export const dynamic = "force-dynamic";

/** `/play/replay/[id]` (#1424): treino contra o bot guardado neste navegador; regra de acesso de `/play`. */
export default async function TrainingReplayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requirePageUser(`/play/replay/${encodeURIComponent(id)}`);
  return <ReplayScreen source={{ kind: "training", id }} backHref="/play" />;
}
