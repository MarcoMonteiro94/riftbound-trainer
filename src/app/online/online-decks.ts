/**
 * Opções de deck do lobby de sala e do Quick match no hub online: só starters
 * e decks salvos (o Quick match mostra apenas os legais), com os helpers de
 * chave e `DeckChoice` compartilhados pelas duas telas.
 */

import type { PlayDeckView } from "@/app/play/play-decks";
import type { Seat } from "@/lib/sim/engine";
import type { DeckChoice } from "@/lib/sim/online";

/** One deck the online screens can submit as `DeckChoice` (starters and saved decks). */
export interface OnlineDeckOption {
  readonly kind: "starter" | "saved";
  readonly id: string;
  readonly name: string;
  readonly legend: string;
  readonly isLegal: boolean;
}

export function onlineDeckOptions(
  decks: readonly PlayDeckView[],
  options: { readonly legalOnly?: boolean } = {},
): OnlineDeckOption[] {
  return decks.flatMap((deck) => {
    if (deck.kind !== "starter" && deck.kind !== "saved") return [];
    if (options.legalOnly === true && !deck.isLegal) return [];
    return [
      {
        kind: deck.kind,
        id: deck.id,
        name: deck.name,
        legend: deck.legendName,
        isLegal: deck.isLegal,
      },
    ];
  });
}

export function deckOptionKey(option: Pick<OnlineDeckOption, "kind" | "id">): string {
  return `${option.kind}:${option.id}`;
}

export function deckChoiceOf(option: OnlineDeckOption): DeckChoice {
  if (option.kind === "starter") {
    return { kind: "starter", id: option.id === "garen" ? "garen" : "annie" };
  }
  return { kind: "saved", id: option.id };
}

export function defaultDeckOptionKey(seat: Seat): string {
  return seat === "p1" ? "starter:annie" : "starter:garen";
}
