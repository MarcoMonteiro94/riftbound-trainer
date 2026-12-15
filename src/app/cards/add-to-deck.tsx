"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { addBlockReason, addSlotFor, type CatalogCard, type CatalogSummary } from "@/lib/sim/cards";
import { deckEditorHref, newDeckWithCardHref, type EditableDeck } from "./editable-decks";
import styles from "./add-to-deck.module.css";

export interface AddToDeckProps {
  readonly card: CatalogCard;
  readonly catalog: readonly CatalogSummary[];
  readonly decks: readonly EditableDeck[];
  readonly savedDecksUnavailable?: boolean;
}

/**
 * Ação "Add to deck…" da prévia da biblioteca: lista os decks editáveis que
 * aceitam a carta (e explica por que os outros não aceitam) e leva ao editor
 * com a carta já adicionada. Um Legend começa um deck novo.
 */
export function AddToDeck({ card, catalog, decks, savedDecksUnavailable = false }: AddToDeckProps) {
  const [open, setOpen] = useState(false);
  const slot = addSlotFor(card);
  const rows = useMemo(() => {
    if (slot === null) return [];
    return decks
      .map((deck) => ({
        deck,
        reason: addBlockReason(deck.list, card, slot, catalog),
      }))
      .sort((a, b) => Number(a.reason !== null) - Number(b.reason !== null));
  }, [decks, card, slot, catalog]);

  if (!open) {
    return (
      <button
        type="button"
        className={styles.open}
        data-testid="add-to-deck-open"
        onClick={() => setOpen(true)}
      >
        Add to deck…
      </button>
    );
  }

  return (
    <div className={styles.chooser} data-testid="add-to-deck">
      <p className={styles.title}>Add {card.name} to a deck</p>
      {card.type === "legend" ? (
        <p className={styles.note}>
          A Legend sets the domain identity of a new deck. Start a new deck with this Legend to
          build around it.
        </p>
      ) : rows.length === 0 ? (
        <p className={styles.note} data-testid="no-editable-decks">
          {savedDecksUnavailable
            ? "Saved decks are unavailable — the local database isn't connected. You can still build a new deck."
            : "No saved decks yet. Start one with this card below."}
        </p>
      ) : (
        <ul className={styles.decks}>
          {rows.map(({ deck, reason }) => (
            <li key={deck.id} className={styles.deck}>
              {reason === null ? (
                <Link
                  href={deckEditorHref(deck, card.name)}
                  className={styles.addLink}
                  aria-label={`Add ${card.name} to ${deck.name}`}
                >
                  Add to {deck.name}
                </Link>
              ) : (
                <div className={styles.blocked} data-testid="deck-blocked">
                  <span className={styles.deckName}>{deck.name}</span>
                  <span className={styles.reason} role="note">
                    {reason}
                  </span>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <Link
        href={newDeckWithCardHref(card.name)}
        className={styles.newDeck}
        data-testid="new-deck-link"
      >
        {card.type === "legend" ? "New deck with this Legend" : "Build a deck with this card"}
      </Link>
      <button type="button" className={styles.cancel} onClick={() => setOpen(false)}>
        Cancel
      </button>
    </div>
  );
}
