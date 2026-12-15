/**
 * Hidden-information steps (E5, #297): choosing a player, revealing a hand,
 * choosing a card from a revealed hand and looking at facedown cards.
 *
 * `choosePlayer` resolves a relative player ("you", "opponent") or asks a
 * `choosePlayer` decision among both seats when `among` is "any". The chosen
 * seat is bound as a `BoundValue` (a string), read by `{ boundPlayer }`.
 * `revealHand` marks every card in the hand as seen by both players and emits
 * one `revealed` event; the cards stay in the hand and are bound by their hand
 * ids. `chooseFromHand` offers only the cards the chooser may see. `seeFacedown`
 * stores a `seeFacedown` effect on the controller for the duration: the
 * projection shows that seat the facedown cards of the opponent, and hides
 * them from the other seat as before.
 */

import { addEffect } from "../../layers";
import { InternalEngineError } from "../../errors";
import { markSeen } from "../../zones";
import {
  SEATS,
  cardInstanceId,
  opponentOf,
  type CardInstanceId,
  type DecisionValue,
  type GameEvent,
  type GameState,
  type Seat,
} from "../../types";
import type { PlayerExpr } from "../condition";
import type { EffectDuration } from "../duration";
import { matchesFilter, seatOfPlayer } from "../evaluate";
import type { ObjectFilter } from "../filter";
import type { StepHandler } from "../interpreter";
import type { TargetCount } from "../targets";

/** "Choose an opponent" / "Choose a player": the seat is bound for later steps. */
export interface ChoosePlayerStep {
  readonly kind: "choosePlayer";
  /** `opponent` (default), `you`, or `any` (a `choosePlayer` decision between the seats). */
  readonly among?: "opponent" | "you" | "any";
  /** Who makes the choice when `among` is `any` (relative; the acting seat by default). */
  readonly chooser?: PlayerExpr;
  readonly bind: string;
}

/** 425: a player reveals every card in their hand to all players. */
export interface RevealHandStep {
  readonly kind: "revealHand";
  readonly who?: PlayerExpr;
  /** The revealed cards, by their ids in the hand. */
  readonly bind?: string;
}

/** Choose cards from a hand, only among the cards the chooser can see (revealed). */
export interface ChooseFromHandStep {
  readonly kind: "chooseFromHand";
  readonly who?: PlayerExpr;
  readonly chooser?: PlayerExpr;
  readonly filter?: ObjectFilter;
  readonly count?: TargetCount;
  readonly bind: string;
}

/** "You can look at their facedown cards this turn." */
export interface SeeFacedownStep {
  readonly kind: "seeFacedown";
  readonly duration: EffectDuration;
  readonly bind?: string;
}

declare module "../step" {
  interface StepKinds {
    choosePlayer: ChoosePlayerStep;
    revealHand: RevealHandStep;
    chooseFromHand: ChooseFromHandStep;
    seeFacedown: SeeFacedownStep;
  }
}

const chosenIds = (value: DecisionValue): CardInstanceId[] =>
  Array.isArray(value) ? value.map((id) => cardInstanceId(String(id))) : [];

const choosePlayer: StepHandler<ChoosePlayerStep> = {
  run: (draft, step, env) => {
    const controller = env.frame.controller;
    const among = step.among ?? "opponent";
    const options: Seat[] =
      among === "any" ? [...SEATS] : among === "you" ? [controller] : [opponentOf(controller)];
    if (options.length === 1) return { did: true, value: options[0]! };
    const seat =
      step.chooser === undefined
        ? undefined
        : seatOfPlayer(draft as GameState, env.evalCtx, step.chooser, env.ctx.events);
    return { ask: { kind: "choosePlayer", options }, ...(seat === undefined ? {} : { seat }) };
  },
  resume: (_draft, _step, answer) => {
    if (answer !== "p1" && answer !== "p2") {
      throw new InternalEngineError("choosePlayer answers a seat");
    }
    return { did: true, value: answer };
  },
};

const revealHand: StepHandler<RevealHandStep> = {
  run: (draft, step, env) => {
    const seat = seatOfPlayer(
      draft as GameState,
      env.evalCtx,
      step.who ?? "opponent",
      env.ctx.events,
    );
    const cards = [...draft.players[seat].hand];
    const events: GameEvent[] = [];
    if (cards.length > 0) {
      for (const viewer of SEATS) markSeen(draft, cards, viewer);
      events.push({
        kind: "revealed",
        seat,
        cards,
        defIds: cards.map((id) => draft.cards[id]!.defId),
      });
    }
    env.ctx.events.push(...events);
    return { did: cards.length > 0, value: cards };
  },
};

function handBounds(count: TargetCount, available: number): { min: number; max: number } {
  if (count === "anyNumber") return { min: 0, max: available };
  if ("upTo" in count) return { min: 0, max: Math.min(count.upTo, available) };
  return { min: Math.min(count.exact, available), max: Math.min(count.exact, available) };
}

const chooseFromHand: StepHandler<ChooseFromHandStep> = {
  run: (draft, step, env) => {
    const state = draft as GameState;
    const owner = seatOfPlayer(state, env.evalCtx, step.who ?? "you", env.ctx.events);
    const chooser = seatOfPlayer(state, env.evalCtx, step.chooser ?? "you", env.ctx.events);
    const hand = state.players[owner].hand;
    const options = hand.filter((id) => {
      const card = state.cards[id];
      if (!card) return false;
      // Only cards the chooser may see: own hand always, an opponent's only when revealed/seen.
      if (owner !== chooser && card.seenBy?.includes(chooser) !== true) return false;
      if (step.filter === undefined) return true;
      return matchesFilter(
        state,
        id,
        { ...step.filter, zone: "hand" } as ObjectFilter,
        env.evalCtx,
        { anyZone: true },
      );
    });
    const { min, max } = handBounds(step.count ?? { exact: 1 }, options.length);
    if (options.length === 0 || max === 0) return { did: false, value: [] };
    return { ask: { kind: "chooseObjects", options, min, max }, seat: chooser };
  },
  resume: (_draft, _step, answer) => {
    const chosen = chosenIds(answer);
    return { did: chosen.length > 0, value: chosen };
  },
};

const seeFacedown: StepHandler<SeeFacedownStep> = {
  run: (draft, step, env) => {
    const source = env.frame.source;
    if (source === null) return { did: false, value: [] };
    addEffect(
      draft,
      env.ctx.defs,
      {
        sourceId: source,
        target: env.frame.controller,
        op: { kind: "seeFacedown" },
        duration: step.duration,
      },
      env.ctx.rules.effectProviders,
    );
    return { did: true, value: [] };
  },
};

export const HIDDEN_STEP_HANDLERS: Readonly<Record<string, StepHandler>> = Object.freeze({
  choosePlayer: choosePlayer as StepHandler,
  revealHand: revealHand as StepHandler,
  chooseFromHand: chooseFromHand as StepHandler,
  seeFacedown: seeFacedown as StepHandler,
});
