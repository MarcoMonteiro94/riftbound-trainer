import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/guard";
import { isAdminEmail } from "@/lib/admin";
import { parseFeedbackListParams } from "@/lib/feedback";
import { firstSearchParam } from "@/lib/search-params";
import { FeedbackScreen } from "./feedback-screen";
import styles from "./feedback.module.css";

export const metadata: Metadata = { title: "Feedback · Riftbound Trainer" };
export const dynamic = "force-dynamic";

/**
 * `/feedback` (#1210): lista de feedbacks/bug reports do usuário (ou todos
 * para admin), filtros por status com contagem e o diálogo "New feedback".
 * Página sob sessão (#1042); os dados vêm de `/api/feedback` no cliente
 * (mesmo padrão de /stats e /leaderboard, #1133).
 */
export default async function FeedbackPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string | string[]; page?: string | string[] }>;
}) {
  const user = await requirePageUser("/feedback");
  const params = await searchParams;
  const filters = parseFeedbackListParams({
    status: firstSearchParam(params.status),
    page: firstSearchParam(params.page),
  });
  return (
    <main className={styles.page} data-testid="feedback-page">
      <FeedbackScreen
        key={`${filters.status}:${filters.page}`}
        initialStatus={filters.status}
        initialPage={filters.page}
        admin={isAdminEmail(user.email)}
      />
    </main>
  );
}
