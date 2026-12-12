/**
 * Deck actions shared by reducers: drawing (409) with Burn Out (432) and
 * recycling (417).
 */

import type { Draft } from "immer";
import { ConservationError } from "./errors";
import { gainPoints } from "./points";
import { shuffle } from "./rng";
import {
  opponentOf,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameEvent,
  type GameState,
  type Seat,
} from "./types";
import { moveCard } from "./zones";

/**
 * Draw `count` cards from the top of the seat's Main Deck into its hand and
 * return their new ids (409).
 *
 * Drawing from an empty Main Deck is a Burn Out (432), a direct rule, not a
 * replacement: the player draws what it can (432.1.a, 432.2.a), recycles its
 * trash into the Main Deck in random order (432.2.b), an opponent gains 1
 * point (432.2.c; in a 1v1 the only opponent, so no decision) and the draw
 * goes on (432.2.d). With the trash empty too the deck stays empty: that card
 * is not drawn and the next one burns out again (432.3), one point per card.
 * Phase 2 must check victory here, between Burn Outs (432.3.c), not only at
 * the next Cleanup. The trash goes to the Main Deck as a whole (432.2.b); a
 * rune in the trash would belong in the Rune Deck (417.1.b), but nothing puts
 * one there yet. Burn Out events go to `events` when given.
 */
export function drawCards(
  draft: Draft<GameState>,
  seat: Seat,
  count: number,
  events?: GameEvent[],
): CardInstanceId[] {
  const drawn: CardInstanceId[] = [];
  for (let i = 0; i < count; i++) {
    if (draft.players[seat].mainDeck.length === 0) {
      const burned = burnOut(draft, seat);
      events?.push(...burned);
    }
    const top = draft.players[seat].mainDeck[0];
    if (top === undefined) continue;
    drawn.push(moveCard(draft, top, { zone: "hand", seat }));
  }
  return drawn;
}

/**
 * 432.2.b–c: recycle the trash into the Main Deck at random, then the
 * opponent gains 1 point. Returns the `burnOut` event and the point's
 * `pointsGained`.
 */
function burnOut(draft: Draft<GameState>, seat: Seat): GameEvent[] {
  const trash = [...draft.players[seat].trash];
  let order = trash;
  if (trash.length > 1) {
    const shuffled = shuffle(draft.rng, trash);
    draft.rng = shuffled.rng;
    order = shuffled.items;
  }
  for (const id of order) moveCard(draft, id, { zone: "mainDeck", seat, position: "bottom" });
  const pointTo = opponentOf(seat);
  return [
    { kind: "burnOut", seat, recycled: trash.length, pointTo },
    ...gainPoints(draft, pointTo, 1, "burnOut"),
  ];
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
