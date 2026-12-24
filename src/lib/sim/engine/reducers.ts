/**
 * Reducers: one per intent type. A reducer receives an Immer draft, validates
 * with `reject` before mutating, and returns the events it produced.
 */

import { current, type Draft } from "immer";
import { assertPriority, passPriority as passChainPriority, type EngineRules } from "./chain";
import { markCleanup } from "./cleanup";
import { decisionKind } from "./decisions";
import { paidCostOf } from "./decision-kinds";
import { drawCards, recycle } from "./deck";
import { activateAbility } from "./dsl/activated";
import { hide } from "./hide";
import { playCard, playTiming } from "./play";
import { winGame } from "./points";
import { activatePayWith, activateRuneAbility } from "./rune-abilities";
import { passFocus as passShowdownFocus } from "./showdown";
import { standardMove } from "./standard-move";
import type { Reject } from "./errors";
import type { IntentOf, IntentType } from "./intents";
import {
  opponentOf,
  type CardDefinitionMap,
  type GameEvent,
  type GameState,
  type PendingDecision,
} from "./types";
import { endMainPhase, startFirstTurn } from "./turn";
import { OPENING_HAND_SIZE } from "./config";
import { nextInt } from "./rng";
import { SEATS, cardInstanceId, type CardInstance, type CardInstanceId, type Seat } from "./types";

export interface ReducerContext {
  readonly defs: CardDefinitionMap;
  readonly rules: EngineRules;
  readonly reject: Reject;
}

export type Reducer<T extends IntentType> = (
  draft: Draft<GameState>,
  intent: IntentOf<T>,
  ctx: ReducerContext,
) => GameEvent[];

/** 650–651.1: the conceding player leaves; in 1v1 the other player wins. */
export const concede: Reducer<"concede"> = (draft, intent) => {
  // Nothing is left to decide or run in a finished match (196).
  return [winGame(draft, opponentOf(intent.seat), "concede")];
};

/**
 * 164.2: a rune's Add abilities from its script (`activateRuneAbility`). Activating an
 * ability is a Discretionary Action, so it needs Priority (312.1, 316.5.b,
 * 411.1). Add Reactions may also be activated without Priority while a cost is
 * being paid (204.4.b.1, 430.3, 445.2.c): that happens inside `playCard`
 * (`payWith`), not through this intent.
 */
export const activateRune: Reducer<"activateRune"> = (draft, intent, { defs, rules, reject }) => {
  if (draft.status.kind !== "playing") reject("game_not_started", "The game has not started");
  assertPriority(draft as GameState, intent.seat, reject);
  const timing = playTiming(draft as GameState, intent.seat);
  return activateRuneAbility(draft, intent.seat, intent.runeId, intent.ability, timing, {
    defs,
    rules,
    reject,
  });
};

/**
 * 487.4–487.5, #606: `seat` locks in one of its three battlefields. The pick is
 * secret (it only shows as "chosen") until both seats have picked; then both
 * battlefield cards enter the Battlefield Zone together and the coin toss of
 * 115 runs on the match's rng, so the winner is fixed by the seed.
 */
export const chooseBattlefield: Reducer<"chooseBattlefield"> = (
  draft,
  intent,
  { rules, reject },
) => {
  const setup = draft.setup;
  if (draft.status.kind !== "setup" || draft.turn.phase !== "battlefield" || !setup) {
    reject("invalid_phase", "Battlefields are chosen during setup, before the coin toss");
  }
  if (setup!.picked[intent.seat]) {
    reject("invalid_intent", `${intent.seat} already chose a battlefield`);
  }
  if (intent.index >= setup!.options[intent.seat].length) {
    reject("invalid_intent", `There is no battlefield ${intent.index} to choose`);
  }
  setup!.picks[intent.seat] = intent.index;
  setup!.picked[intent.seat] = true;
  const events: GameEvent[] = [{ kind: "battlefieldChosen", seat: intent.seat }];
  if (!SEATS.every((seat) => setup!.picked[seat])) return events;

  // 487.5: the chosen battlefields enter together; ids are minted only now, so
  // an id says nothing about the pick (128.3).
  const revealed: { seat: Seat; card: CardInstanceId }[] = [];
  for (const seat of SEATS) {
    const defId = setup!.options[seat][setup!.picks[seat]!]!;
    const id = cardInstanceId(`c${draft.nextInstance}`);
    draft.nextInstance += 1;
    const card = {
      id,
      defId,
      owner: seat,
      controller: seat,
      exhausted: false,
      damage: 0,
      damageBy: {},
      lastDamage: null,
    };
    draft.cards[id] = card as CardInstance as Draft<CardInstance>;
    draft.battlefields.push({
      card: id,
      owner: seat,
      controller: null,
      contestedBy: null,
      units: [],
      gear: [],
      facedown: null,
      staged: { showdown: false, combat: false },
    });
    revealed.push({ seat, card: id });
  }
  events.push({ kind: "battlefieldsRevealed", battlefields: revealed });

  // Practice fixed the First Player (`GameConfig.firstPlayer`): no toss, no choice.
  if (setup!.forcedFirst) {
    beginMulligan(draft, setup!.forcedFirst, rules);
    return events;
  }

  // 115: a fair random method (the seeded rng) picks who chooses the turn order.
  // In a series the previous game's loser chooses instead (#1487); the toss still
  // runs so the rng stays aligned.
  const toss = nextInt(draft.rng, SEATS.length);
  draft.rng = toss.rng;
  const loser = setup!.turnOrderChooser;
  const winner = loser ?? SEATS[toss.value]!;
  draft.setup = {
    options: { p1: [], p2: [] },
    picks: { p1: null, p2: null },
    picked: { p1: true, p2: true },
    coinWinner: winner,
    ...(loser ? { turnOrderChooser: loser } : {}),
  };
  draft.turn.phase = "turnOrder";
  events.push({ kind: "coinToss", winner, ...(loser ? { previousLoser: true as const } : {}) });
  return events;
};

/** 116–117: the First Player is known; each seat draws 4 and the simultaneous mulligan begins. */
function beginMulligan(draft: Draft<GameState>, first: Seat, rules: EngineRules): void {
  draft.turn.firstPlayer = first;
  draft.turn.turnPlayer = first;
  draft.turn.phase = "mulligan";
  draft.turn.mulliganPending = { p1: true, p2: true };
  delete draft.setup;
  for (const seat of [first, opponentOf(first)]) {
    drawCards(draft, seat, OPENING_HAND_SIZE, rules);
  }
}

/**
 * 115–116, #606: the coin toss winner decides to go first or second, then each
 * player draws the opening hand and the simultaneous mulligan (117, #1030)
 * begins with both seats pending.
 */
export const chooseTurnOrder: Reducer<"chooseTurnOrder"> = (draft, intent, ctx) => {
  const { rules, reject } = ctx;
  if (draft.status.kind !== "setup" || draft.turn.phase !== "turnOrder" || !draft.setup) {
    reject("invalid_phase", "The turn order is chosen after the coin toss");
  }
  if (intent.seat !== draft.setup!.coinWinner) {
    reject("not_your_turn", "Only the coin toss winner chooses the turn order");
  }
  const first = intent.order === "first" ? intent.seat : opponentOf(intent.seat);
  beginMulligan(draft, first, rules);
  return [{ kind: "turnOrderChosen", seat: intent.seat, order: intent.order, firstPlayer: first }];
};

/**
 * 117, #1030: both seats choose at the same time. Each player sets aside 0–2
 * cards from hand; the choice stays hidden until both locked in, then both
 * swaps resolve atomically in fixed seat order: draw as many (117.2) and
 * recycle the set-aside cards (117.3). Drawing first means a set-aside card
 * cannot come straight back. The resolution order (p1, then p2) is fixed, so
 * the order the two intents arrive never changes the result. After both the
 * match is ready for turn 1 (118).
 */
export const mulligan: Reducer<"mulligan"> = (draft, intent, { defs, rules, reject }) => {
  if (draft.status.kind !== "setup" || draft.turn.phase !== "mulligan") {
    reject("invalid_phase", "Mulligans happen only during setup");
  }
  if (!draft.turn.mulliganPending[intent.seat]) {
    reject("invalid_intent", `${intent.seat} already chose a mulligan`);
  }
  const hand = draft.players[intent.seat].hand;
  for (const id of intent.cardIds) {
    if (!hand.includes(id)) reject("invalid_intent", `Card ${id} is not in ${intent.seat}'s hand`);
  }

  draft.hiddenMulligan = {
    ...(draft.hiddenMulligan ?? {}),
    [intent.seat]: [...intent.cardIds],
  };
  draft.turn.mulliganPending[intent.seat] = false;
  const events: GameEvent[] = [{ kind: "mulliganChosen", seat: intent.seat }];
  if (SEATS.some((seat) => draft.turn.mulliganPending[seat])) return events;

  // Both choices are locked in: resolve in fixed seat order (deterministic).
  for (const seat of SEATS) {
    const chosen = draft.hiddenMulligan[seat] ?? [];
    // The set-aside cards stay out of the way: the draw only touches the deck.
    drawCards(draft, seat, chosen.length, rules);
    recycle(draft, seat, chosen, defs);
    events.push({ kind: "mulligan", seat, count: chosen.length });
  }
  delete draft.hiddenMulligan;
  draft.turn.phase = "ready";
  return events;
};

/** 118, 302: the First Player starts turn 1 after both mulligans (117). */
export const startGame: Reducer<"startGame"> = (draft, intent, { reject }) => {
  if (draft.status.kind !== "setup" || draft.turn.phase !== "ready") {
    reject("invalid_phase", "The game starts once, after both mulligans");
  }
  if (intent.seat !== draft.turn.firstPlayer) {
    reject("not_your_turn", `The First Player, ${draft.turn.firstPlayer}, starts the game`);
  }
  // The walk to the Main Phase runs in `settleChain` (`turn.ts`).
  startFirstTurn(draft);
  return [];
};

/**
 * 316.9: only the Turn Player ends the turn (410, 411.1), in their Main Phase
 * and in a Neutral Open State (316.5.b): no Showdown and nothing on the chain. Ending the turn
 * is a Discretionary Action, so the Turn Player must hold Priority (312.1).
 */
export const endTurn: Reducer<"endTurn"> = (draft, intent, { reject }) => {
  if (draft.status.kind !== "playing") reject("game_not_started", "The game has not started");
  if (intent.seat !== draft.turn.turnPlayer) {
    reject("not_your_turn", `It is ${draft.turn.turnPlayer}'s turn`);
  }
  if (draft.turn.phase !== "main") {
    reject("invalid_phase", `The turn ends from the Main Phase, not ${draft.turn.phase}`);
  }
  if (draft.showdown !== null) {
    reject("showdown_in_progress", "The turn ends only in a Neutral State (no Showdown)");
  }
  if (draft.chain.items.length > 0 || draft.resolving) {
    reject("chain_not_empty", "The turn ends only in a Neutral Open State (empty chain)");
  }
  assertPriority(draft as GameState, intent.seat, reject);
  // The walk to the next Main Phase runs in `settleChain` (`turn.ts`).
  endMainPhase(draft);
  return [];
};

/**
 * 347.2: the player with Focus passes it, in a Showdown Open State (empty
 * chain). After every player passed in sequence the Showdown closes (348). A
 * Non-Combat Showdown ends and a Cleanup follows: the state goes back to
 * Neutral Open (319.1) and the points of a Conquer are checked for victory
 * (323.1). A Combat Showdown goes on to the Combat Damage Step instead, which
 * skips the FEPR and cancels the Tasks (467.3); the Resolution Step performs
 * the Combat Cleanup (468.1).
 */
export const passFocus: Reducer<"passFocus"> = (draft, intent, { defs, rules, reject }) => {
  if (draft.status.kind !== "playing") reject("game_not_started", "The game has not started");
  const showdown = draft.showdown;
  if (showdown === null) return reject("no_focus", "There is no Showdown, so no Focus to pass");
  if (showdown.focus !== intent.seat) {
    reject("no_focus", `${intent.seat} does not have Focus (${showdown.focus ?? "nobody"} has it)`);
  }
  if (draft.chain.items.length > 0 || draft.resolving) {
    reject("chain_not_empty", "Focus is passed only in a Showdown Open State (empty chain)");
  }
  assertPriority(draft as GameState, intent.seat, reject);
  const events: GameEvent[] = [];
  const combat = showdown.kind === "combat";
  if (passShowdownFocus(draft, intent.seat, { defs, events, rules }) && !combat) {
    markCleanup(draft, "openClosedTransition");
  }
  return events;
};

/**
 * 338.1.b, 339–340: only the player with Priority passes it. When both have
 * passed in sequence the newest item resolves and the cycle restarts
 * (340.3–340.4); otherwise the other seat gains Priority.
 */
export const passPriority: Reducer<"passPriority"> = (draft, intent, { defs, rules, reject }) => {
  if (draft.status.kind !== "playing") reject("game_not_started", "The game has not started");
  assertPriority(draft as GameState, intent.seat, reject);
  if (draft.chain.items.length === 0) {
    reject(
      "chain_empty",
      draft.showdown === null
        ? "There is no chain to pass Priority on; end the turn instead"
        : "There is no chain to pass Priority on; pass Focus instead",
    );
  }
  const events: GameEvent[] = [];
  passChainPriority(draft, intent.seat, { defs, rules, events });
  return events;
};

/**
 * 412: the deciding seat answers the pending decision. A "yes" that pays a
 * cost (a trigger's, 383.3.b) may first activate rune Add abilities
 * (`payWith`, 430.3), without Priority, as while playing a card. The answer must match
 * the kind's schema and be legal (`isLegal`); then the decision is cleared and
 * the kind's `resume` continues the Task that asked. The queued Tasks run
 * again afterwards, in `settleChain`.
 */
export const decide: Reducer<"decide"> = (draft, intent, { defs, rules, reject }) => {
  const decision = draft.pendingDecision as GameState["pendingDecision"];
  if (decision === null) return reject("no_pending_decision", "There is no decision to answer");
  if (intent.seat !== decision.seat) {
    reject("not_your_decision", `${decision.seat} makes this decision, not ${intent.seat}`);
  }
  if (intent.decisionId !== decision.id) {
    reject("invalid_intent", `Decision ${intent.decisionId} is not pending (${decision.id} is)`);
  }
  const kind = decisionKind(decision.kind, rules);
  const parsed = kind.answerSchema.safeParse(intent.answer);
  if (!parsed.success || !kind.isLegal(draft as GameState, decision, parsed.data)) {
    reject("invalid_intent", `Not a legal answer to ${decision.kind}`);
  }
  // 430.3: Add abilities activated while paying the cost a "yes" pays.
  const payWith = intent.payWith ?? [];
  if (payWith.length > 0 && (paidCostOf(decision, parsed.data) === null || parsed.data === false)) {
    reject(
      "invalid_intent",
      "Add abilities are activated here only to pay the cost of a yes (430.3)",
    );
  }
  // 430.3: as on a card's cost, the timing is the one before the cost is paid.
  const timing = playTiming(draft as GameState, intent.seat);
  // A plain copy: the draft entry is about to be cleared.
  const answered = current(draft.pendingDecision!) as PendingDecision;
  draft.pendingDecision = null;
  const events: GameEvent[] = [
    {
      kind: "decided",
      id: answered.id,
      seat: answered.seat,
      decision: answered.kind,
      ...(answered.kind === "yesNo" && typeof parsed.data === "boolean"
        ? { answer: parsed.data }
        : {}),
    },
  ];
  // Without Priority (430.3: Add Reactions while a cost is paid), before it is paid.
  events.push(...activatePayWith(draft, intent.seat, payWith, timing, { defs, rules, reject }));
  kind.resume(draft, parsed.data, { defs, events, rules, decision: answered });
  return events;
};

export const REDUCERS: { readonly [T in IntentType]: Reducer<T> } = {
  concede,
  activateRune,
  chooseBattlefield,
  chooseTurnOrder,
  mulligan,
  startGame,
  endTurn,
  passPriority,
  passFocus,
  playCard,
  hide,
  activateAbility,
  decide,
  standardMove,
};
