import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/guard";
import { FeedbackDetailScreen } from "../feedback-screen";
import styles from "../feedback.module.css";

export const metadata: Metadata = { title: "Feedback detail · Riftbound Trainer" };
export const dynamic = "force-dynamic";

/**
 * `/feedback/[id]` (#1210): detalhe do feedback com descrição, screenshot,
 * snapshot do bug report + log, resposta do admin e, para admin, controles de
 * status/resposta e o botão de criar issue no GitHub. A API garante 404 para
 * feedback alheio/inexistente (nunca vaza existência).
 */
export default async function FeedbackDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requirePageUser(`/feedback/${id}`);
  return (
    <main className={styles.detailPage} data-testid="feedback-detail-page">
      <FeedbackDetailScreen id={id} />
    </main>
  );
}
