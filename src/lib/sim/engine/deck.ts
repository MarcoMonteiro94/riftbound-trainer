/**
 * Deck actions shared by reducers: drawing (409) and recycling (417).
 */

import type { Draft } from "immer";
import { ConservationError } from "./errors";
import { shuffle } from "./rng";
import type { CardDefinitionMap, CardInstanceId, GameState, Seat } from "./types";
import { moveCard } from "./zones";

/**
 * Draw `count` cards from the top of the seat's Main Deck into its hand and
 * return their new ids. Burn Out (an empty deck) comes in a later issue; until
 * then drawing past the bottom is an engine bug.
 */
export function drawCards(draft: Draft<GameState>, seat: Seat, count: number): CardInstanceId[] {
  const drawn: CardInstanceId[] = [];
  for (let i = 0; i < count; i++) {
    const top = draft.players[seat].mainDeck[0];
    if (top === undefined) throw new ConservationError(`drawCards: ${seat}'s Main Deck is empty`);
    drawn.push(moveCard(draft, top, { zone: "hand", seat }));
  }
  return drawn;
}

/**
 * Recycle cards the seat owns (417): runes go to the bottom of the Rune Deck
 * in the order given, which is the owner's choice (417.5.a); every other card
 * goes to the bottom of the Main Deck, and two or more of them go in a random
 * order drawn from the match rng (417.1.a, 417.5). Callers validate the cards;
 * a card the seat does not own is an engine bug and throws.
 */
export function recycle(
  draft: Draft<GameState>,
  seat: Seat,
  cardIds: readonly CardInstanceId[],
  defs: CardDefinitionMap,
): void {
  const main: CardInstanceId[] = [];
  const runes: CardInstanceId[] = [];
  for (const id of cardIds) {
    const instance = draft.cards[id];
    if (!instance) throw new ConservationError(`recycle: unknown card ${id}`);
    if (instance.owner !== seat) {
      throw new ConservationError(`recycle: ${id} belongs to ${instance.owner}, not ${seat}`);
    }
    const def = defs[instance.defId];
    if (!def) throw new ConservationError(`recycle: no definition for ${instance.defId}`);
    (def.type === "rune" ? runes : main).push(id);
  }

  if (main.length > 1) {
    const shuffled = shuffle(draft.rng, main);
    draft.rng = shuffled.rng;
    main.splice(0, main.length, ...shuffled.items);
  }
  for (const id of main) moveCard(draft, id, { zone: "mainDeck", seat, position: "bottom" });
  for (const id of runes) moveCard(draft, id, { zone: "runeDeck", seat, position: "bottom" });
}
