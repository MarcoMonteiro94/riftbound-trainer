import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/guard";
import { notFound } from "next/navigation";
import { StateLink, StateScreen } from "@/components/states/StateScreen";
import { getCardCatalog, toCatalogIndex } from "@/lib/sim/cards";
import { getDeckAction } from "../actions";
import { DeckEditor } from "../deck-editor";
import { PersistenceNotice } from "../persistence-notice";

export const metadata: Metadata = { title: "Deck · Riftbound Trainer" };
export const dynamic = "force-dynamic";

/** `/decks/[id]`: the editor on a saved deck. */
export default async function DeckPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string; add?: string }>;
}) {
  await requirePageUser("/decks");
  const { id } = await params;
  const { saved, add } = await searchParams;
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
      <StateScreen
        eyebrow="Error"
        title="This deck link is not valid"
        testId="deck-load-error"
        description="The deck id is malformed. Check the link or go back to your deck list."
      >
        <StateLink href="/decks" primary>
          Decks
        </StateLink>
        <StateLink href="/play">Play</StateLink>
      </StateScreen>
    );
  }
  return (
    <main>
      <DeckEditor
        initial={result.value}
        catalog={toCatalogIndex(getCardCatalog())}
        justCreated={saved === "1"}
        initialAdd={add}
      />
    </main>
  );
}
