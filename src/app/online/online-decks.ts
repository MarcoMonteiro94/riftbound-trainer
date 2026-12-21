/**
 * Opções de deck do hub, do lobby de sala e do Quick match online: starters e
 * decks salvos (inclusive os inválidos, com issues para o picker), com os
 * helpers de chave e `DeckChoice` compartilhados pelas telas.
 */

import type { PlayDeckView } from "@/app/play/play-decks";
import type { Seat } from "@/lib/sim/engine";
import { DEFAULT_SEAT_COSMETICS, type SeatCosmetics } from "@/lib/cosmetics";
import type { DeckChoice, PublicDeckSummary, RoomView } from "@/lib/sim/online";

/** One deck the online screens can submit as `DeckChoice` (starters and saved decks). */
export interface OnlineDeckOption {
  readonly kind: "starter" | "saved";
  readonly id: string;
  readonly name: string;
  readonly legend: string;
  readonly isLegal: boolean;
  /** Legend/Champion art from the catalog; empty when the catalog has no art. */
  readonly artUrls?: readonly (string | null)[];
  /** English deck construction issues (empty when legal). */
  readonly issues?: readonly string[];
  /** Deck editor route for "Fix in deck editor". */
  readonly editHref?: string;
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
        artUrls: deck.artUrls,
        issues: deck.issues,
        ...(deck.editHref === undefined ? {} : { editHref: deck.editHref }),
      },
    ];
  });
}

export function deckOptionKey(option: Pick<OnlineDeckOption, "kind" | "id">): string {
  return `${option.kind}:${option.id}`;
}

export function deckOptionSlug(key: string): string {
  return key.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
}

export function deckMeta(option: Pick<OnlineDeckOption, "kind" | "legend">): string {
  return option.kind === "starter" ? "Starter deck" : `Saved deck · ${option.legend}`;
}

export function deckChoiceOf(option: OnlineDeckOption, cosmetics?: SeatCosmetics): DeckChoice {
  const isDefault =
    cosmetics === undefined ||
    (cosmetics.playmat === DEFAULT_SEAT_COSMETICS.playmat &&
      cosmetics.cardback === DEFAULT_SEAT_COSMETICS.cardback);
  const decor = isDefault ? {} : { cosmetics };
  if (option.kind === "starter") {
    return { kind: "starter", id: option.id === "garen" ? "garen" : "annie", ...decor };
  }
  return { kind: "saved", id: option.id, ...decor };
}

export function defaultDeckOptionKey(seat: Seat): string {
  return seat === "p1" ? "starter:annie" : "starter:garen";
}

/** Finds the picker key whose public summary matches the deck the server holds. */
export function deckKeyForSummary(
  decks: readonly OnlineDeckOption[],
  summary: Pick<PublicDeckSummary, "name" | "legend">,
): string | undefined {
  const exact = decks.filter(
    (option) => option.name === summary.name && option.legend === summary.legend,
  );
  const starter = exact.find((option) => option.kind === "starter");
  if (starter !== undefined) return deckOptionKey(starter);
  if (exact[0] !== undefined) return deckOptionKey(exact[0]);
  const byName = decks.find((option) => option.name === summary.name);
  if (byName !== undefined) return deckOptionKey(byName);
  const byLegend = decks.find((option) => option.legend === summary.legend);
  return byLegend === undefined ? undefined : deckOptionKey(byLegend);
}

/**
 * Keeps the lobby deck key in sync with the server's seat deck (#1119): a
 * reload starts with no local key, so it must show the deck stored in the room
 * instead of the seat's default starter.
 */
export function syncSelectedDeckKey(
  current: string | null,
  decks: readonly OnlineDeckOption[],
  seat: Seat,
  room: RoomView,
): string {
  const summary = room.seats[seat]?.deck;
  if (summary === undefined) return current ?? defaultDeckOptionKey(seat);
  const currentOption = decks.find((option) => deckOptionKey(option) === current);
  if (
    current !== null &&
    currentOption !== undefined &&
    currentOption.name === summary.name &&
    currentOption.legend === summary.legend
  ) {
    return current;
  }
  return deckKeyForSummary(decks, summary) ?? current ?? defaultDeckOptionKey(seat);
}

/** The hub's default deck: Annie when present, otherwise the first legal option. */
export function defaultHubDeckKey(decks: readonly OnlineDeckOption[]): string | undefined {
  const annie = decks.find((option) => deckOptionKey(option) === "starter:annie");
  if (annie !== undefined) return deckOptionKey(annie);
  const legal = decks.find((option) => option.isLegal);
  return legal === undefined ? undefined : deckOptionKey(legal);
}
