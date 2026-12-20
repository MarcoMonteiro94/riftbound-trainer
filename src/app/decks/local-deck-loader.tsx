"use client";

import Link from "next/link";
import type { CatalogIndex } from "@/lib/sim/cards";
import { DeckEditor } from "./deck-editor";
import styles from "./decks.module.css";
import { useLocalDecks } from "./local-deck";

export interface LocalDeckLoaderProps {
  readonly id: string;
  readonly catalog: CatalogIndex;
  readonly justCreated?: boolean;
  readonly initialAdd?: string;
}

/** Loads a local draft from localStorage after mount, then opens the editor on it. */
export function LocalDeckLoader({
  id,
  catalog,
  justCreated = false,
  initialAdd,
}: LocalDeckLoaderProps) {
  const decks = useLocalDecks();
  if (decks === null) {
    return (
      <p role="status" className={styles.muted} data-testid="local-deck-loading">
        Loading local draft…
      </p>
    );
  }
  const deck = decks.find((candidate) => candidate.id === id) ?? null;
  if (deck === null) {
    return (
      <div className={styles.empty} data-testid="local-deck-not-found">
        <p className={styles.emptyTitle}>Local draft not found.</p>
        <p className={styles.muted}>It may have been deleted or saved on another browser.</p>
        <Link href="/decks">Deck list</Link>
      </div>
    );
  }
  return (
    <DeckEditor
      key={deck.id}
      initial={{
        id: deck.id,
        name: deck.name,
        list: deck.list,
        ...(deck.cardArts === undefined ? {} : { cardArts: deck.cardArts }),
      }}
      catalog={catalog}
      justCreated={justCreated}
      initialAdd={initialAdd}
    />
  );
}
