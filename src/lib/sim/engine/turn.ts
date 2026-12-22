/**
 * The structure of a turn (314–317) as an explicit state machine.
 *
 * A turn walks Awaken → Beginning (Beginning Step, Scoring Step) → Channel →
 * Draw → Main → Ending (Ending Step, Expiration Step), then the next player
 * becomes the Turn Player (317.3). `startGame` and `endTurn` start a walk
 * (`TurnState.walk`) that `settleChain` runs stage by stage up to the next
 * Main Phase, where the Turn Player acts (316.5). Between two stages the
 * triggers of the stage go on the chain and resolve, in that step (383.3.c,
 * 312.2.c: whoever controls the newest item gets Priority), and a decision
 * asked during the walk is answered; then the walk goes on. A "once each
 * turn" that triggered in the Ending Phase is counted in that turn (386.3),
 * since the next one only starts (and resets the counts) afterwards. Without
 * triggers or decisions the whole walk still runs inside one intent.
 *
 * Every move between phases is a phase transition: it marks a Cleanup (319.2)
 * and runs the Outstanding Tasks at once, so each transition shows up as its
 * own `cleanup` event, before the `phaseStarted` of the next phase.
 *
 * Card triggers at these moments ("at the start of the Beginning Phase", "at
 * the end of turn"...) are triggered abilities on `phaseStarted` and
 * `stepStarted` (`dsl/triggers.ts`). The hooks in `TURN_HOOKS` are the places
 * of the built-in effects, always called through that object so tests can
 * replace them; nothing outside the engine and its tests should patch them.
 *
 * Rules reading: 383.3.c lets triggers go on the chain in any state on any
 * turn, and 312.2.c–d give Priority in a Closed State whatever the phase, so
 * a step's triggers open a chain in that step. 317.2.f restarts the
 * Expiration Step when an item was Finalized (went through FEPR) during it;
 * a trigger declined or removed before being Finalized does not count.
 */

import type { Draft } from "immer";
import type { EngineRules } from "./chain";
import { markCleanup, runTasks } from "./cleanup";
import { activeEffects } from "./dsl/passives";
import { SKIP_PHASE_EFFECTS } from "./effect-filters";
import { drawCards } from "./deck";
import { InternalEngineError } from "./errors";
import { queuePosition } from "./extra-turns";
import { perform, resetReplacementUses } from "./replacement";
import { emptyTurnCounters } from "./turn-counters";
import { emptyRunePools } from "./runes";
import { channelPhaseLimit, hasRestriction } from "./restrictions";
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
  type TurnWalk,
  type WalkStage,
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
 * Begin turn 1 with the First Player (118, 302): the walk to its Main Phase
 * runs in `settleChain`. The caller has validated that setup is over.
 */
export function startFirstTurn(draft: Draft<GameState>): void {
  draft.status = { kind: "playing" };
  draft.turn.walk = { next: "turnStart", firstTurn: true } as Draft<TurnWalk>;
}

/**
 * 316.9: the Turn Player ends the Main Phase. The walk through the Ending
 * Phase, the turn change (317.3) and the next Start of Turn runs in
 * `settleChain`. The caller has validated the intent (Turn Player, Main
 * Phase, Neutral Open State).
 */
export function endMainPhase(draft: Draft<GameState>): void {
  draft.turn.walk = { next: "endingStep" };
}

/* ---------------------------------------------------------------- */
/*  The walk                                                        */
/* ---------------------------------------------------------------- */

/**
 * The stages that open with a phase transition (319.2): leaving the phase
 * the turn is in marks a Cleanup, run at once, before the stage's own work.
 */
const OPENS_WITH_TRANSITION: ReadonlySet<WalkStage> = new Set([
  "endingStep",
  "turnStart",
  "beginningStep",
  "channelPhase",
  "drawPhase",
  "mainPhase",
]);

/**
 * Run the next stage of the turn walk, if one is under way. `settleChain`
 * calls it only when nothing else is left to do: no Task, no trigger waiting,
 * an empty chain, no Showdown or Combat and no decision pending (334–336).
 * So what triggers in a
 * step goes on the chain in that step (383.3.c) and resolves there, with
 * Priority given as in any Closed State (312.2.c–d), before the walk goes on;
 * a decision asked during the walk (a Cleanup, a trigger's "you may") is
 * answered and the walk then resumes from where it stopped. Returns whether
 * a stage ran.
 */
export function advanceTurnWalk(draft: Draft<GameState>, ctx: TurnContext): boolean {
  const walk = draft.turn.walk;
  if (walk === undefined) return false;
  if (draft.status.kind !== "playing") {
    delete draft.turn.walk;
    return false;
  }
  const stage = walk.next;
  if (OPENS_WITH_TRANSITION.has(stage) && walk.entered !== true) {
    // The stage's own work runs in the next step: what the Cleanup triggered
    // goes on the chain first, still in the phase being left (and, before a
    // new turn, counted in the turn that ends, 386.3), and a decision it
    // asked is answered first.
    walk.entered = true;
    transition(draft, ctx);
    // The Cleanup may have ended the game (196); `status` is re-read on purpose.
    if ((draft.status as GameState["status"]).kind === "finished") delete draft.turn.walk;
    return true;
  }
  delete walk.entered;
  STAGES[stage](draft, walk, ctx);
  return true;
}

/**
 * 317.2.f: an item went through FEPR while the walk waited after the
 * Expiration Step, so the step starts over. `settleChain` calls it for each
 * item it finalizes.
 */
export function noteFinalizedDuringWalk(draft: Draft<GameState>): void {
  const walk = draft.turn.walk;
  if (walk?.next === "expirationCheck") walk.fepr = true;
}

type Stage = (draft: Draft<GameState>, walk: Draft<TurnWalk>, ctx: TurnContext) => void;

const STAGES: Readonly<Record<WalkStage, Stage>> = {
  // 317.1: Ending Step.
  endingStep: (draft, walk, ctx) => {
    setPhase(draft, "ending", ctx);
    enterStep(draft, "ending", ctx);
    walk.next = "expirationStep";
    TURN_HOOKS.endingStepEffects(draft, ctx);
  },
  // 317.2: Expiration Step.
  expirationStep: (draft, walk, ctx) => {
    delete walk.fepr;
    walk.next = "expirationCheck";
    enterStep(draft, "expiration", ctx);
    // 317.2.a–d: the Ending Special Cleanup heals units, expires "this turn"
    // effects and empties every Rune Pool (step 3e, the only end-of-turn
    // emptying: 167 and 317.2.d describe the same one).
    markCleanup(draft, "phaseTransition", { special: "ending" });
    ctx.events.push(...runTasks(draft, ctx));
  },
  // 317.2.e–f: restart the step while items go through FEPR.
  expirationCheck: (draft, walk, ctx) => {
    const fepr = walk.fepr === true;
    delete walk.fepr;
    if (TURN_HOOKS.expirationStepTriggers(draft, ctx) || fepr) {
      const restarts = (walk.restarts ?? 0) + 1;
      if (restarts > MAX_EXPIRATION_RESTARTS) {
        throw new InternalEngineError(
          `Expiration Step restarted more than ${MAX_EXPIRATION_RESTARTS} times`,
        );
      }
      walk.restarts = restarts;
      walk.next = "expirationStep";
      return;
    }
    delete walk.restarts;
    walk.next = "turnStart";
  },
  // 317.3: the next player in the queue becomes the Turn Player: a queued
  // Additional Turn first (735, 738), else the next regular turn (736–737).
  turnStart: (draft, walk, ctx) => {
    const turn = draft.turn;
    const { seat, extra } = nextTurn(turn, walk.firstTurn === true);
    delete walk.firstTurn;
    turn.number += 1;
    turn.turnPlayer = seat;
    // 487.7: an Additional Turn is a turn the player started, like any other.
    turn.turnsStarted[seat] += 1;
    // 371: "N times each turn" replacements start over.
    resetReplacementUses(draft);
    // 386.3: "once / N times each turn" passives and abilities start over.
    draft.abilityUses = {};
    // 472: one Score per battlefield per turn, so the records start empty.
    draft.scoredThisTurn = { p1: [], p2: [] };
    draft.conqueredThisTurn = { p1: [], p2: [] };
    // 812.1.c: "this turn" starts over.
    draft.finalizedThisTurn = { p1: [], p2: [] };
    draft.activatedAbilitiesThisTurn = { p1: [], p2: [] };
    draft.unitDeathsThisTurn = { p1: 0, p2: 0 };
    draft.unitDeathsDuringBeginningThisTurn = { p1: 0, p2: 0 };
    draft.turnCounters = emptyTurnCounters() as unknown as Draft<GameState>["turnCounters"];
    delete draft.hiddenFinalizedCards;
    // A previous Combat is no longer "the last Combat" of the current turn.
    delete draft.lastCombat;
    // Per-turn Move counts ("the third time I move in a turn") start over.
    for (const card of Object.values(draft.cards)) {
      if (card.movesThisTurn !== undefined) delete card.movesThisTurn;
    }
    ctx.events.push({
      kind: "turnStarted",
      number: turn.number,
      turnPlayer: seat,
      ...(extra ? { extra: true as const } : {}),
    });
    setPhase(draft, "awaken", ctx);
    walk.next = "beginningStep";
    awaken(draft, seat, ctx);
  },
  // 315.2.a: Beginning Step.
  beginningStep: (draft, walk, ctx) => {
    setPhase(draft, "beginning", ctx);
    enterStep(draft, "beginning", ctx);
    walk.next = "scoringStep";
    TURN_HOOKS.beginningStepEffects(draft, ctx);
  },
  // 315.2.b: Scoring Step.
  scoringStep: (draft, walk, ctx) => {
    enterStep(draft, "scoring", ctx);
    walk.next = "channelPhase";
    TURN_HOOKS.scoringStep(draft, ctx);
  },
  // 315.3: Channel Phase.
  channelPhase: (draft, walk, ctx) => {
    setPhase(draft, "channel", ctx);
    walk.next = "drawPhase";
    channelPhase(draft, draft.turn.turnPlayer, ctx);
  },
  // 315.4: Draw Phase. A "skip your Draw Phase" effect skips the phase whole.
  drawPhase: (draft, walk, ctx) => {
    const seat = draft.turn.turnPlayer;
    const skipped = activeEffects(
      draft as GameState,
      ctx.defs,
      ctx.rules.effectProviders,
      SKIP_PHASE_EFFECTS,
    ).some(
      (effect) =>
        effect.op.kind === "skipPhase" && effect.op.phase === "draw" && effect.target === seat,
    );
    walk.next = "mainPhase";
    if (skipped) return;
    setPhase(draft, "draw", ctx);
    const drawn = drawCards(draft, seat, CARDS_PER_DRAW_PHASE, ctx.rules, ctx.events);
    if (drawn.length > 0) ctx.events.push({ kind: "cardsDrawn", seat, cards: drawn });
  },
  // 316: Main Phase. The walk ends here: the Turn Player acts (316.5).
  mainPhase: (draft, _walk, ctx) => {
    setPhase(draft, "main", ctx);
    delete draft.turn.walk;
    // 316.2–316.4: every Rune Pool empties, then start-of-Main effects.
    emptyRunePools(draft);
    TURN_HOOKS.startOfMainEffects(draft, ctx);
  },
};

/**
 * Who plays the next turn, and whether it is an Additional Turn. Updates the
 * queue: the extra turn taken leaves it (737); a regular turn clears the
 * position of the previous extras.
 */
function nextTurn(
  turn: Draft<GameState>["turn"],
  firstTurn: boolean,
): { seat: Seat; extra: boolean } {
  if (firstTurn) {
    delete turn.extraTurn;
    delete turn.extraTurns;
    return { seat: turn.firstPlayer, extra: false };
  }
  const queued = turn.extraTurns;
  if (queued !== undefined && queued.length > 0) {
    const [seat, ...rest] = queued as readonly Seat[];
    // The regular turn they were inserted after stays the queue position (737).
    turn.extraTurn = { after: queuePosition(turn) };
    if (rest.length > 0) turn.extraTurns = rest;
    else delete turn.extraTurns;
    return { seat: seat!, extra: true };
  }
  const seat = opponentOf(queuePosition(turn));
  delete turn.extraTurn;
  return { seat, extra: false };
}

/** 319.2: a phase transition marks a Cleanup, run at once. */
function transition(draft: Draft<GameState>, ctx: TurnContext): void {
  markCleanup(draft, "phaseTransition");
  ctx.events.push(...runTasks(draft, ctx));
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

/* ---------------------------------------------------------------- */
/*  Phase Tasks                                                     */
/* ---------------------------------------------------------------- */

/**
 * 315.1.b, 416.3.a: the Turn Player readies every Game Object they control on
 * the board: permanents and runes in their Base and at battlefields, and their
 * legend. Facedown cards have no ready status to change. Readying changes a
 * status (319.7), so it marks a Cleanup when something was exhausted.
 */
function awaken(draft: Draft<GameState>, seat: Seat, ctx: TurnContext): void {
  const onBoard: CardInstanceId[] = [
    ...draft.players[seat].base,
    ...draft.players[seat].legendZone,
    ...draft.battlefields.flatMap((bf) => [...bf.units, ...bf.gear]),
  ];
  let changed = false;
  for (const id of onBoard) {
    const card = draft.cards[id]!;
    if (
      card.controller === seat &&
      card.exhausted &&
      !hasRestriction(draft as GameState, ctx.defs, id, "ready", ctx.rules.effectProviders)
    ) {
      card.exhausted = false;
      ctx.events.push({ kind: "readied", card: id, by: seat });
      changed = true;
    }
  }
  if (changed) markCleanup(draft, "statusChange");
}

/**
 * 315.3.b: channel 2 runes, or as many as the Rune Deck holds (315.3.b.1). In
 * a Duel the player going second channels one more in their first Channel
 * Phase (487.7). A continuous effect may cap the count ("only channel 1 rune",
 * Sandstone Chimera). The runes enter the board (319.6).
 */
function channelPhase(draft: Draft<GameState>, seat: Seat, ctx: TurnContext): void {
  const firstChannelOfSecond =
    seat !== draft.turn.firstPlayer && draft.turn.turnsStarted[seat] === 1;
  const base = RUNES_PER_CHANNEL_PHASE + (firstChannelOfSecond ? SECOND_PLAYER_EXTRA_RUNES : 0);
  const limit = channelPhaseLimit(draft as GameState, ctx.defs, seat, ctx.rules.effectProviders);
  const count = limit === undefined ? base : Math.min(base, limit);
  const executed = perform(
    draft,
    { kind: "channelRunes", seat, amount: count, exhausted: false },
    { rules: ctx.rules, defs: ctx.defs },
  );
  const runes = executed
    .filter(({ event }) => event.kind === "channelRunes")
    .flatMap(({ cards }) => cards);
  if (runes.length > 0) markCleanup(draft, "boardChange");
}
