/**
 * Um deck que pode receber uma carta da biblioteca (`/cards` → editor): os
 * salvos no banco e os rascunhos locais do browser. Tipo compartilhado entre
 * o server component de `/cards` e o chooser cliente.
 */

import type { DeckList } from "@/lib/sim/cards";

export interface EditableDeck {
  readonly id: string;
  readonly name: string;
  readonly list: DeckList;
  /** Local draft in this browser (`local-…`), edited at `/decks/local/<id>`. */
  readonly local?: boolean;
}

export function deckEditorHref(deck: EditableDeck, cardName: string): string {
  const base = deck.local ? `/decks/local/${deck.id}` : `/decks/${deck.id}`;
  return `${base}?add=${encodeURIComponent(cardName)}`;
}

export function newDeckWithCardHref(cardName: string): string {
  return `/decks/new?add=${encodeURIComponent(cardName)}`;
}
