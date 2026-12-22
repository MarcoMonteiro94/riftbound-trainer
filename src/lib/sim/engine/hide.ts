/**
 * Hide (422) and the Hidden keyword (811): paying [A] to put a card facedown
 * at a battlefield the player controls.
 *
 * 811.1.a: while a Hidden card is in its controller's hand or Champion Zone,
 * on their turn, in an Open State, they may pay [A] to hide it at a
 * battlefield they control whose Facedown Zone is empty (107.3.b–c). Hide is
 * a Discretionary Action (422.2): it needs Priority, uses no chain and
 * resolves at once. Playing the card from the Facedown Zone, ignoring its base
 * cost, is `playCard`'s (`play.ts`, 811.1.b); leaving the zone when control of
 * the battlefield is lost is the Cleanup's (`cleanup.ts`, 107.3.d).
 *
 * The card keeps nothing of its hand life (124): `moveCard` gives it a new id
 * and records the turn in `BattlefieldState.hiddenOnTurn`. The event names
 * neither the card nor that id (107.3.f).
 */

import { assertPriority, turnState } from "./chain";
import { activeEffects, definitionsMayHavePassiveOp } from "./dsl/passives";
import { HIDE_COST_EFFECTS, HIDE_LIMIT_EFFECTS } from "./effect-filters";
import type { EffectProvider } from "./layers";
import { hasKeyword } from "./keywords";
import { playTiming } from "./play";
import { activatePayWith } from "./rune-abilities";
import { payCost, spendContext } from "./runes";
import { recordSpent } from "./turn-counters";
import { isIllegalIntentError } from "./errors";
import type { Reducer } from "./reducers";
import { locateCard, moveCard } from "./zones";
import type {
  CardDefinitionMap,
  CardInstanceId,
  ContinuousEffect,
  Cost,
  GameState,
  Seat,
} from "./types";

/** 811.1.a: the price of hiding a card, [A]. */
export const HIDE_COST: Cost = Object.freeze({ energy: 0, power: Object.freeze(["A" as const]) });

/**
 * The Base Costs of Hide now for `seat`: [A] by default (index 0), followed by
 * the alternatives of active `hideCost` effects ("You may pay [1] to hide a
 * card with [Hidden] instead of [A]"). An `ignore` effect ("You can hide cards
 * ignoring costs this turn") leaves the single free cost.
 */
export function hideCostOptions(
  state: GameState,
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[],
  seat: Seat,
  effects?: readonly ContinuousEffect[],
): Cost[] {
  if (
    effects === undefined &&
    !definitionsMayHavePassiveOp(defs, "hideCost") &&
    !state.effects.some((effect) => effect.op.kind === "hideCost") &&
    state.delayed.length === 0
  ) {
    return [HIDE_COST];
  }
  let ignore = false;
  const alternatives: Cost[] = [];
  for (const effect of effects ?? activeEffects(state, defs, providers, HIDE_COST_EFFECTS)) {
    if (effect.target !== seat || effect.op.kind !== "hideCost") continue;
    if (effect.op.ignore === true) ignore = true;
    const alternative = effect.op.alternative;
    if (alternative !== undefined) {
      alternatives.push({
        energy: alternative.energy ?? 0,
        power: [...(alternative.power ?? [])],
      });
    }
  }
  if (ignore) return [{ energy: 0, power: [] }];
  return [HIDE_COST, ...alternatives];
}

/**
 * How many Hidden cards `battlefield` may hold: 1 (107.3.b), plus any
 * `hideLimit` effects on it ("You may hide an additional card here", Bandle
 * Tree).
 */
export function facedownLimitOf(
  state: GameState,
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[],
  battlefield: CardInstanceId,
  effects?: readonly ContinuousEffect[],
): number {
  if (
    effects === undefined &&
    !definitionsMayHavePassiveOp(defs, "hideLimit") &&
    !state.effects.some((effect) => effect.op.kind === "hideLimit") &&
    state.delayed.length === 0
  ) {
    return 1;
  }
  let limit = 1;
  for (const effect of effects ?? activeEffects(state, defs, providers, HIDE_LIMIT_EFFECTS)) {
    if (effect.op.kind === "hideLimit" && effect.target === battlefield) {
      limit += effect.op.amount;
    }
  }
  return limit;
}

/**
 * 811.1.a, 422: the Turn Player hides a Hidden card from their hand or
 * Champion Zone, in an Open State (nothing on the chain), at a battlefield
 * they control with an empty Facedown Zone, paying Hide's cost ([A] by
 * default, or the chosen alternative). Any rejection undoes what the payment
 * did (`payWith` activations included).
 */
export const hide: Reducer<"hide"> = (draft, intent, { defs, rules, reject }) => {
  const { seat } = intent;
  const state = draft as GameState;
  if (state.status.kind !== "playing") reject("game_not_started", "The game has not started");
  const card = Object.hasOwn(draft.cards, intent.cardId) ? draft.cards[intent.cardId] : undefined;
  if (!card) return reject("card_not_found", `No card ${intent.cardId}`);
  const where = locateCard(state, intent.cardId);
  if (
    (where?.zone !== "hand" && where?.zone !== "championZone") ||
    where.seat !== seat ||
    card.controller !== seat
  ) {
    return reject(
      "invalid_target",
      `${intent.cardId} is not in ${seat}'s hand or Champion Zone (it is in ${where?.zone ?? "nowhere"})`,
    );
  }
  const def = Object.hasOwn(defs, card.defId) ? defs[card.defId] : undefined;
  if (!def || !hasKeyword(state, defs, intent.cardId, "hidden", rules.effectProviders)) {
    return reject("invalid_target", `${def?.name ?? intent.cardId} does not have Hidden`);
  }
  if (state.turn.turnPlayer !== seat) {
    reject("not_your_turn", "A card is hidden only on its player's own turn");
  }
  if (!turnState(state).open || draft.resolving) {
    reject("chain_not_empty", "A card is hidden only in an Open State (empty chain)");
  }
  const index = state.battlefields.findIndex((bf) => bf.card === intent.battlefieldId);
  const bf = state.battlefields[index];
  if (bf === undefined) {
    return reject("invalid_location", `No battlefield ${intent.battlefieldId}`);
  }
  const named = defs[state.cards[bf.card]!.defId]?.name ?? "that battlefield";
  if (bf.controller !== seat) {
    return reject("invalid_location", `${seat} does not control ${named}`);
  }
  const hiddenCount = (bf.facedown === null ? 0 : 1) + (bf.facedownExtra?.length ?? 0);
  const limit = facedownLimitOf(state, defs, rules.effectProviders, bf.card);
  if (hiddenCount >= limit) {
    return reject(
      "invalid_location",
      limit === 1
        ? `${named} already has a facedown card`
        : `${named} already has all its facedown cards`,
    );
  }
  assertPriority(state, seat, reject);

  const costOptions = hideCostOptions(state, defs, rules.effectProviders, seat);
  const cost = costOptions[intent.costChoice ?? 0];
  if (cost === undefined) {
    return reject("invalid_intent", `Hide has no cost ${intent.costChoice}`);
  }
  // 811.1.a: pay Hide's cost. Add abilities need no Priority (430.3), timed as before the cost.
  const timing = playTiming(state, seat);
  const events = activatePayWith(draft, seat, intent.payWith ?? [], timing, {
    defs,
    rules,
    reject,
  });
  const paid = payCost(draft.runePools[seat] as GameState["runePools"][typeof seat], cost, [], {
    context: spendContext(state, { kind: "other" }),
  });
  if (isIllegalIntentError(paid)) return reject(paid.code, paid.message);
  draft.runePools[seat] = paid;
  recordSpent(draft, seat, { energy: cost.energy, power: cost.power.length });

  moveCard(
    draft,
    intent.cardId,
    { zone: "facedown", battlefield: index },
    { controller: seat, allowExtraFacedown: limit > 1 },
  );
  events.push({ kind: "cardHidden", seat, battlefield: bf.card });
  return events;
};
