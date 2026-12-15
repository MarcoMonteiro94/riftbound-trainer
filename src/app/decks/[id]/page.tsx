import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCardCatalog } from "@/lib/sim/cards";
import { getDeckAction } from "../actions";
import { DeckEditor } from "../deck-editor";
import { PersistenceNotice } from "../persistence-notice";
import styles from "../decks.module.css";

export const metadata: Metadata = { title: "Deck · Riftbound Trainer" };
export const dynamic = "force-dynamic";

/** `/decks/[id]`: the editor on a saved deck. */
export default async function DeckPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  const { id } = await params;
  const { saved } = await searchParams;
  let result: Awaited<ReturnType<typeof getDeckAction>> | null = null;
  try {
    result = await getDeckAction(id);
  } catch {
    result = null;
  }
  if (result === null || (!result.ok && result.code === "unavailable")) {
    return (
      <main>
        <PersistenceNotice testId="deck-load-error" />
      </main>
    );
  }
  if (!result.ok) {
    if (result.code === "not_found") notFound();
    return (
      <main>
        <div className={styles.empty} role="alert" data-testid="deck-load-error">
          <p className={styles.emptyTitle}>This deck link is not valid.</p>
          <Link href="/decks">Deck list</Link>
        </div>
      </main>
    );
  }
  return (
    <main>
      <DeckEditor initial={result.value} catalog={getCardCatalog()} justCreated={saved === "1"} />
    </main>
  );
}
