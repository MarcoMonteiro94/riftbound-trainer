/**
 * Deck actions shared by reducers: drawing (409, with Burn Out through the
 * replacement pipeline) and recycling (417).
 */

import type { Draft } from "immer";
import type { EngineRules } from "./chain";
import { ConservationError } from "./errors";
import { shuffle } from "./rng";
import {
  type CardDefinitionMap,
  type CardInstanceId,
  type GameEvent,
  type GameState,
  type Seat,
} from "./types";
import { hasScriptReplacement, perform } from "./replacement";
import { moveCard } from "./zones";

/**
 * Draw `count` cards from the top of the seat's Main Deck into its hand and
 * return their new ids (409).
 *
 * The draw is performed as a replaceable `takeFromMainDeck` event (370), so
 * replacement effects see it first. Drawing from an empty Main Deck is the
 * Burn Out rule interceptor (432, 369.2; see `replacement.ts`), whose events
 * go to `events` when given. While the deck stays empty it burns out again,
 * and those Burn Outs can end the game at once (432.3.c.1): callers check
 * `status` after a draw.
 */
export function drawCards(
  draft: Draft<GameState>,
  seat: Seat,
  count: number,
  rules: EngineRules,
  events?: GameEvent[],
): CardInstanceId[] {
  if (count <= 0) return [];
  if (!hasScriptReplacement(draft as GameState, rules.replacementRuntime?.defs, "wouldDraw")) {
    return perform(draft, { kind: "takeFromMainDeck", seat, count, to: "hand" }, { rules, events })
      .filter((done) => done.event.kind === "takeFromMainDeck" && done.event.to === "hand")
      .flatMap((done) => done.cards);
  }
  return perform(draft, { kind: "wouldDraw", seat, count, to: "hand" }, { rules, events })
    .filter((done) => done.event.kind === "wouldDraw")
    .flatMap((done) => done.cards);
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

/**
 * Recycle cards the seat owns in the order given (417.5.a, the owner's
 * choice): each goes to the bottom of its deck after the ones before it, so
 * the last one ends at the very bottom. Returns their new ids (124).
 */
export function recycleInOrder(
  draft: Draft<GameState>,
  seat: Seat,
  cardIds: readonly CardInstanceId[],
  defs: CardDefinitionMap,
  events?: GameEvent[],
): CardInstanceId[] {
  return cardIds.map((id) => {
    const instance = draft.cards[id];
    if (!instance) throw new ConservationError(`recycle: unknown card ${id}`);
    if (instance.owner !== seat) {
      throw new ConservationError(`recycle: ${id} belongs to ${instance.owner}, not ${seat}`);
    }
    const def = defs[instance.defId];
    if (!def) throw new ConservationError(`recycle: no definition for ${instance.defId}`);
    const zone = def.type === "rune" ? "runeDeck" : "mainDeck";
    return moveCard(draft, id, { zone, seat, position: "bottom" }, events ? { events } : {});
  });
}

/** The event of `recycleInOrder`: `moved` are the ids the cards got in the deck. */
export function recycledEvent(
  state: GameState,
  seat: Seat,
  moved: readonly CardInstanceId[],
): Extract<GameEvent, { kind: "recycled" }> {
  const runes = moved.filter((id) => state.players[seat].runeDeck.includes(id)).length;
  return { kind: "recycled", seat, count: moved.length, ...(runes > 0 ? { runes } : {}) };
}
