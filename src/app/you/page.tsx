import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/guard";
import { getViewer } from "@/lib/auth/profile";
import { defaultSeason } from "@/lib/stats";
import { parseYouFilters } from "./you-data";
import { YouFilterInvalid, YouView } from "./you-view";
import styles from "./you.module.css";

export const metadata: Metadata = { title: "You · Riftbound Trainer" };
export const dynamic = "force-dynamic";

/**
 * `/you` (S7, #1101): resumo pessoal, top decks e histórico paginado de
 * partidas online. Página sob sessão (#1042); os dados vêm das APIs S6
 * `/api/me/stats` e `/api/me/matches`, nunca de e-mail/UUID no cliente.
 */
export default async function YouPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePageUser("/you");
  const viewer = await getViewer();
  const params = await searchParams;
  const parsed = parseYouFilters({
    get: (name) => {
      const value = params[name];
      return typeof value === "string" ? value : null;
    },
  });
  const displayName =
    viewer?.profile?.displayName?.trim() ||
    viewer?.user.displayName?.trim() ||
    user.displayName?.trim() ||
    "Player";
  const profile = { displayName, premium: viewer?.premium === true };
  const currentSeason = defaultSeason();

  return (
    <main className={styles.page} data-testid="you-page">
      {parsed.ok ? (
        <YouView profile={profile} filters={parsed.value} currentSeason={currentSeason} />
      ) : (
        <YouFilterInvalid message={parsed.error} profile={profile} />
      )}
    </main>
  );
}
