/**
 * The structure of a turn (314–317) as an explicit state machine.
 *
 * A turn walks Awaken → Beginning (Beginning Step, Scoring Step) → Channel →
 * Draw → Main → Ending (Ending Step, Expiration Step), then the next player
 * becomes the Turn Player (317.3). Every phase but the Main has no decision
 * in Phase 1, so it ends as soon as its Tasks are done (305) and the next one
 * starts: `startGame` and `endTurn` run the whole walk inside one intent and
 * stop in the next Main Phase, where the Turn Player acts (316.5).
 *
 * Every move between phases is a phase transition: it marks a Cleanup (319.2)
 * and runs the Outstanding Tasks at once, so each transition shows up as its
 * own `cleanup` event, before the `phaseStarted` of the next phase.
 *
 * The effects cards add at these moments ("at the start of the Beginning
 * Phase", "at the end of turn"...) are Phase 3. Their places are the hooks in
 * `TURN_HOOKS`, always called through that object so tests can replace them;
 * nothing outside the engine and its tests should patch them.
 */

import type { Draft } from "immer";
import type { EngineRules } from "./chain";
import { markCleanup, runTasks } from "./cleanup";
import { drawCards } from "./deck";
import { InternalEngineError } from "./errors";
import { resetReplacementUses } from "./replacement";
import { channel, emptyRunePools } from "./runes";
import { holdControlledBattlefields } from "./scoring";
import {
  opponentOf,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameEvent,
  type GamePhase,
  type GameState,
  type Seat,
  type TurnStep,
} from "./types";

/** Runes the Turn Player channels in the Channel Phase (315.3.b, 431.4.a). */
export const RUNES_PER_CHANNEL_PHASE = 2;
/** Extra runes the player going second channels in their first Channel Phase (487.7). */
export const SECOND_PLAYER_EXTRA_RUNES = 1;
/** Cards the Turn Player draws in the Draw Phase (315.4.b). */
export const CARDS_PER_DRAW_PHASE = 1;

/**
 * How many times one Expiration Step may restart (317.2.f). The rules set no
 * limit; this only turns an endless restart (an engine bug) into an error.
 */
export const MAX_EXPIRATION_RESTARTS = 100;

export interface TurnContext {
  readonly defs: CardDefinitionMap;
  /** Where the walk pushes the events it produces. */
  readonly events: GameEvent[];
  /** The rules of this call (hooks, decision and replacement kinds). */
  readonly rules: EngineRules;
}

/** A place where game effects take place at a moment of the turn. */
export type TurnHook = (draft: Draft<GameState>, ctx: TurnContext) => void;

/**
 * 317.2.e–f: run what triggered during the Expiration Step through FEPR and
 * return whether any item did, which restarts the step.
 */
export type ExpirationHook = (draft: Draft<GameState>, ctx: TurnContext) => boolean;

/**
 * Hooks for the timing points of the turn. Card effects are Phase 3, so all
 * but the Scoring Step are no-ops for now.
 */
export const TURN_HOOKS: {
  /** 315.2.a.1: "at the start of the Beginning Phase" effects. */
  beginningStepEffects: TurnHook;
  /** 315.2.b, 471.2: the Turn Player Holds the battlefields they control. */
  scoringStep: TurnHook;
  /** 316.4: "at the start of the Main Phase" effects. */
  startOfMainEffects: TurnHook;
  /** 317.1: "at the end of this turn" and "at end of turn" effects. */
  endingStepEffects: TurnHook;
  /** 317.2.e–f: items that went through FEPR in the Expiration Step. Phase 3. */
  expirationStepTriggers: ExpirationHook;
} = {
  beginningStepEffects: () => {},
  scoringStep: holdControlledBattlefields,
  startOfMainEffects: () => {},
  endingStepEffects: () => {},
  expirationStepTriggers: () => false,
};

/* ---------------------------------------------------------------- */
/*  Entry points                                                    */
/* ---------------------------------------------------------------- */

/**
 * Begin turn 1 with the First Player (118, 302) and walk it to its Main Phase.
 * The caller has validated that setup is over.
 */
export function startFirstTurn(draft: Draft<GameState>, ctx: TurnContext): void {
  draft.status = { kind: "playing" };
  beginTurn(draft, draft.turn.firstPlayer, ctx);
}

/**
 * 316.9: the Turn Player ends the Main Phase. Walk the Ending Phase, pass the
 * turn (317.3) and walk the next turn to its Main Phase. The caller has
 * validated the intent (Turn Player, Main Phase, Neutral Open State).
 */
export function endMainPhase(draft: Draft<GameState>, ctx: TurnContext): void {
  enterPhase(draft, "ending", ctx);
  if (stopped(draft)) return;

  // 317.1: Ending Step.
  enterStep(draft, "ending", ctx);
  TURN_HOOKS.endingStepEffects(draft, ctx);

  // 317.2: Expiration Step, restarted while items go through FEPR (317.2.f).
  for (let restarts = 0; ; restarts++) {
    if (restarts > MAX_EXPIRATION_RESTARTS) {
      throw new InternalEngineError(
        `Expiration Step restarted more than ${MAX_EXPIRATION_RESTARTS} times`,
      );
    }
    enterStep(draft, "expiration", ctx);
    // 317.2.a–d: the Ending Special Cleanup heals units, expires "this turn"
    // effects and empties every Rune Pool (step 3e, the only end-of-turn
    // emptying: 167 and 317.2.d describe the same one).
    markCleanup(draft, "phaseTransition", { special: "ending" });
    ctx.events.push(...runTasks(draft, ctx));
    if (stopped(draft)) return;
    if (!TURN_HOOKS.expirationStepTriggers(draft, ctx)) break;
  }

  // 317.3: the next player becomes the Turn Player (no extra turns in Phase 1).
  beginTurn(draft, opponentOf(draft.turn.turnPlayer), ctx);
}

/* ---------------------------------------------------------------- */
/*  The walk                                                        */
/* ---------------------------------------------------------------- */

/** Start a turn for `seat` and walk its Start of Turn (315) up to the Main Phase (316). */
function beginTurn(draft: Draft<GameState>, seat: Seat, ctx: TurnContext): void {
  // The move into Awaken is a phase transition too (from Ending, or from setup).
  transition(draft, ctx);
  if (stopped(draft)) return;
  const turn = draft.turn;
  turn.number += 1;
  turn.turnPlayer = seat;
  turn.turnsStarted[seat] += 1;
  // 371: "N times each turn" replacements start over.
  resetReplacementUses(draft);
  // 386.3: "once / N times each turn" passives and abilities start over.
  draft.abilityUses = {};
  // 472: one Score per battlefield per turn, so the record starts empty.
  draft.scoredThisTurn = { p1: [], p2: [] };
  // 812.1.c: "this turn" starts over.
  draft.finalizedThisTurn = { p1: [], p2: [] };
  ctx.events.push({ kind: "turnStarted", number: turn.number, turnPlayer: seat });

  setPhase(draft, "awaken", ctx);
  awaken(draft, seat);

  enterPhase(draft, "beginning", ctx);
  if (stopped(draft)) return;
  enterStep(draft, "beginning", ctx);
  TURN_HOOKS.beginningStepEffects(draft, ctx);
  enterStep(draft, "scoring", ctx);
  TURN_HOOKS.scoringStep(draft, ctx);

  enterPhase(draft, "channel", ctx);
  if (stopped(draft)) return;
  channelPhase(draft, seat);

  enterPhase(draft, "draw", ctx);
  if (stopped(draft)) return;
  const drawn = drawCards(draft, seat, CARDS_PER_DRAW_PHASE, ctx.rules, ctx.events);
  if (drawn.length > 0) ctx.events.push({ kind: "cardsDrawn", seat, cards: drawn });
  // 432.3.c.1: repeated Burn Outs can win the game in the middle of the draw.
  if (stopped(draft)) return;

  enterPhase(draft, "main", ctx);
  if (stopped(draft)) return;
  // 316.2–316.4: every Rune Pool empties, then start-of-Main effects.
  emptyRunePools(draft);
  TURN_HOOKS.startOfMainEffects(draft, ctx);
}

/** 319.2: a phase transition marks a Cleanup, run at once. */
function transition(draft: Draft<GameState>, ctx: TurnContext): void {
  markCleanup(draft, "phaseTransition");
  ctx.events.push(...runTasks(draft, ctx));
}

/** Leave the current phase (a transition with its Cleanup) and start `phase`. */
function enterPhase(draft: Draft<GameState>, phase: GamePhase, ctx: TurnContext): void {
  transition(draft, ctx);
  if (stopped(draft)) return;
  setPhase(draft, phase, ctx);
}

function setPhase(draft: Draft<GameState>, phase: GamePhase, ctx: TurnContext): void {
  draft.turn.phase = phase;
  draft.turn.step = null;
  ctx.events.push({ kind: "phaseStarted", turn: draft.turn.number, phase });
}

function enterStep(draft: Draft<GameState>, step: TurnStep, ctx: TurnContext): void {
  draft.turn.step = step;
  ctx.events.push({ kind: "stepStarted", phase: draft.turn.phase as GamePhase, step });
}

/**
 * The match ended during a Cleanup (victory, 323.1) or a repeated Burn Out
 * (432.3.c.1): the walk stops (196).
 * A Cleanup of the walk that asked a player to choose is an engine
 * bug for now: answering does not resume the walk yet, so it must not go on.
 */
function stopped(draft: Draft<GameState>): boolean {
  if (draft.pendingDecision !== null) {
    throw new InternalEngineError(
      `A Cleanup during the turn walk asked for ${draft.pendingDecision.kind}; ` +
        "resuming the walk after a decision is not supported yet",
    );
  }
  return draft.status.kind === "finished";
}

/* ---------------------------------------------------------------- */
/*  Phase Tasks                                                     */
/* ---------------------------------------------------------------- */

/**
 * 315.1.b, 416.3.a: the Turn Player readies every Game Object they control on
 * the board: permanents and runes in their Base and at battlefields, and their
 * legend. Facedown cards have no ready status to change. Readying changes a
 * status (319.7), so it marks a Cleanup when something was exhausted.
 */
function awaken(draft: Draft<GameState>, seat: Seat): void {
  const onBoard: CardInstanceId[] = [
    ...draft.players[seat].base,
    ...draft.players[seat].legendZone,
    ...draft.battlefields.flatMap((bf) => [...bf.units, ...bf.gear]),
  ];
  let changed = false;
  for (const id of onBoard) {
    const card = draft.cards[id]!;
    if (card.controller === seat && card.exhausted) {
      card.exhausted = false;
      changed = true;
    }
  }
  if (changed) markCleanup(draft, "statusChange");
}

/**
 * 315.3.b: channel 2 runes, or as many as the Rune Deck holds (315.3.b.1). In
 * a Duel the player going second channels one more in their first Channel
 * Phase (487.7). The runes enter the board (319.6).
 */
function channelPhase(draft: Draft<GameState>, seat: Seat): void {
  const firstChannelOfSecond =
    seat !== draft.turn.firstPlayer && draft.turn.turnsStarted[seat] === 1;
  const count = RUNES_PER_CHANNEL_PHASE + (firstChannelOfSecond ? SECOND_PLAYER_EXTRA_RUNES : 0);
  if (channel(draft, seat, count).length > 0) markCleanup(draft, "boardChange");
}
