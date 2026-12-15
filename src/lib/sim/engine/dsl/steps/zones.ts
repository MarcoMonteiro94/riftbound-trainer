/**
 * Zone steps: actions that only move cards between zones (F3, #49). Draw
 * (414), discard (423), recycle (417), banish (428), return to hand, reveal
 * (425), look, predict (437) and burn (441). Combat, damage and scoring are
 * not here.
 *
 * Every move goes through `moveCard`, so a card that enters or leaves a
 * non-board zone is a new object (124): it gets a new id and loses its
 * temporary modifications (705, 748). A step's `bind` records the new ids,
 * so "it" in a later step names the card where it is now. Draw and burn take
 * from the Main Deck through `perform(takeFromMainDeck)`, so the Burn Out
 * rule (432) and future replacements see them on one path.
 *
 * Privacy: `look` records the viewer on the cards; `predict` grants the same
 * access through its chooseObjects request. The projection exposes only those
 * objects to that viewer and strips the grants themselves. Opponent options
 * remain nulls; the events carry counts, never ids. A move renews the object
 * and clears its observations (124).
 */

import type { Draft } from "immer";
import { markSeen } from "../../zones";
import { isOnBoard } from "../../damage";
import { drawCards, recycleInOrder } from "../../deck";
import { InternalEngineError } from "../../errors";
import { removeEffectsOffBoard } from "../../layers";
import { markCleanup } from "../../cleanup";
import { perform } from "../../replacement";
import { nextInt } from "../../rng";
import type { CardInstanceId, DecisionValue, GameEvent, GameState, Seat } from "../../types";
import { cardInstanceId } from "../../types";
import { moveCard } from "../../zones";
import type { Amount } from "../amount";
import type { PlayerExpr } from "../condition";
import { evaluateAmount, objectsMatching, seatOfPlayer, type EvalContext } from "../evaluate";
import type { ObjectFilter } from "../filter";
import type { StepEnv, StepHandler, StepOutcome } from "../interpreter";
import type { ObjectRef } from "./status";

/* ---------------------------------------------------------------- */
/*  The steps (AST)                                                 */
/* ---------------------------------------------------------------- */

/** 414: `who` draws `amount` cards from the top of their Main Deck (414.1.a). */
export interface DrawStep {
  readonly kind: "draw";
  /** Relative to the effect's controller, or the owner of a bound object; "you" by default. */
  readonly who?: PlayerExpr;
  readonly amount: Amount;
  /** The drawn cards, by their ids in hand. */
  readonly bind?: string;
}

/**
 * 423: `who` discards `amount` cards from their hand to their trash. The
 * player who discards chooses (423.1.a), among the cards matching `filter`;
 * with `random`, the cards are drawn with the match rng instead.
 */
export interface DiscardStep {
  readonly kind: "discard";
  readonly who?: PlayerExpr;
  readonly amount?: Amount;
  readonly filter?: ObjectFilter;
  readonly random?: boolean;
  /** Discard exactly these cards (chosen by an earlier step, 355.7) instead of choosing by amount. */
  readonly target?: ObjectRef;
  /** The discarded cards, by their new ids in the trash. */
  readonly bind?: string;
}

/**
 * 417: recycle the selected objects to the bottom of their owner's deck
 * (417.1): a rune to the Rune Deck, any other card to the Main Deck. With
 * `amount`, the controller first chooses that many of them. Two or more go in
 * the order their owner chooses (417.5.a, `orderItems`).
 */
export interface RecycleStep {
  readonly kind: "recycle";
  readonly target: ObjectRef;
  readonly amount?: Amount;
  /** The recycled cards, by their new ids in the deck. */
  readonly bind?: string;
}

/**
 * 428: put the selected objects into their owner's Banishment. Not a Kill
 * (428.2.a). With `amount`, the controller first chooses that many.
 */
export interface BanishStep {
  readonly kind: "banish";
  readonly target: ObjectRef;
  readonly amount?: Amount;
  readonly bind?: string;
}

/** Return the selected objects to their owner's hand. With `amount`, the controller chooses. */
export interface ReturnToHandStep {
  readonly kind: "returnToHand";
  readonly target: ObjectRef;
  readonly amount?: Amount;
  readonly bind?: string;
}

/**
 * 425: reveal cards to every player: the `target` objects, or else the top
 * `amount` cards of `who`'s Main Deck. They stay where they are.
 */
export interface RevealStep {
  readonly kind: "reveal";
  readonly who?: PlayerExpr;
  readonly amount?: Amount;
  readonly target?: ObjectRef;
  readonly bind?: string;
}

/**
 * Look at the top `amount` cards of `who`'s Main Deck: only the effect's
 * controller sees them, and they stay there. `bind` names them for a later
 * choice.
 */
export interface LookStep {
  readonly kind: "look";
  readonly who?: PlayerExpr;
  readonly amount: Amount;
  readonly bind?: string;
}

/**
 * 437: look at the top `amount` cards of your Main Deck, recycle any of them
 * (437.1.a; in the order you choose, 417.5.a) and put the others back on top
 * in the order you choose.
 */
export interface PredictStep {
  readonly kind: "predict";
  readonly amount: Amount;
  /** The recycled cards, by their new ids in the deck. */
  readonly bind?: string;
}

/**
 * 441: `who` puts the top `amount` cards of their Main Deck into their trash
 * (441.1.a). With the deck empty it burns out (432; see the PR notes).
 */
export interface BurnStep {
  readonly kind: "burn";
  readonly who?: PlayerExpr;
  readonly amount: Amount;
  /** The burned cards, by their ids in the trash. */
  readonly bind?: string;
}

declare module "../step" {
  interface StepKinds {
    draw: DrawStep;
    discard: DiscardStep;
    recycle: RecycleStep;
    banish: BanishStep;
    returnToHand: ReturnToHandStep;
    reveal: RevealStep;
    look: LookStep;
    predict: PredictStep;
    burn: BurnStep;
  }
}

/* ---------------------------------------------------------------- */
/*  Helpers                                                         */
/* ---------------------------------------------------------------- */

function seatOf(state: GameState, env: StepEnv, who: PlayerExpr = "you"): Seat {
  return seatOfPlayer(state, env.evalCtx, who, env.ctx.events);
}

/** A whole number of cards, at least 0: "any" is every card available. */
function countOf(state: GameState, amount: Amount, ctx: EvalContext, available: number): number {
  const value = evaluateAmount(state, amount, ctx);
  if (value === Number.POSITIVE_INFINITY) return available;
  if (!Number.isInteger(value) || value < 0) {
    throw new InternalEngineError(`A zone step needs a whole number of cards, not ${value}`);
  }
  return value;
}

/** How many to choose: exactly N, or 0 to N for "up to N" and "any". */
function chooseRange(
  state: GameState,
  amount: Amount,
  ctx: EvalContext,
  available: number,
): { min: number; max: number } {
  const optional = amount === "any" || (typeof amount === "object" && "upTo" in amount);
  const max = countOf(state, amount, ctx, available);
  return { min: optional ? 0 : max, max };
}

/** The objects `target` names now, in any zone; a bound id that no longer exists is gone (124). */
function selected(state: GameState, target: ObjectRef, env: StepEnv): CardInstanceId[] {
  if (target === "self") {
    const source = env.frame.source;
    return source !== null && Object.hasOwn(state.cards, source) ? [source] : [];
  }
  if ("bound" in target) {
    const value = env.evalCtx.bindings[target.bound];
    if (value === undefined) throw new InternalEngineError(`${target.bound} is not bound`);
    if (typeof value === "number" || typeof value === "string") {
      throw new InternalEngineError(`${target.bound} is not bound to objects`);
    }
    return value.filter((id) => Object.hasOwn(state.cards, id));
  }
  return objectsMatching(state, target as ObjectFilter, env.evalCtx);
}

const ids = (value: DecisionValue): CardInstanceId[] =>
  Array.isArray(value) ? value.map((id) => cardInstanceId(String(id))) : [];

function memoOf(memo: DecisionValue): Record<string, DecisionValue> {
  if (memo === null || typeof memo !== "object" || Array.isArray(memo)) {
    throw new InternalEngineError("Malformed zone step memo");
  }
  return memo as Record<string, DecisionValue>;
}

/** After cards left the board: their effects end (705, 748) and a Cleanup is due (319.6). */
function leftBoard(draft: Draft<GameState>, any: boolean): void {
  if (!any) return;
  removeEffectsOffBoard(draft, (id) => isOnBoard(draft as GameState, id));
  markCleanup(draft, "boardChange");
}

const done = (cards: readonly CardInstanceId[]): StepOutcome => ({
  did: cards.length > 0,
  value: [...cards],
});

/** Like `done`, for cards that moved: a token that ceased to exist (186.1) is not bound. */
const doneMoved = (draft: Draft<GameState>, cards: readonly CardInstanceId[]): StepOutcome => ({
  did: cards.length > 0,
  value: cards.filter((id) => Object.hasOwn(draft.cards, id)),
});

/**
 * A step that acts on selected objects: all of them, or, with `amount`, the
 * ones the controller chooses (`resume` gets the choice).
 */
function selectThen(
  draft: Draft<GameState>,
  step: { readonly target: ObjectRef; readonly amount?: Amount },
  env: StepEnv,
  act: (cards: CardInstanceId[]) => StepOutcome,
): StepOutcome {
  const options = selected(draft as GameState, step.target, env);
  if (step.amount === undefined) return act(options);
  const { min, max } = chooseRange(draft as GameState, step.amount, env.evalCtx, options.length);
  return { ask: { kind: "chooseObjects", options, min, max } };
}

/* ---------------------------------------------------------------- */
/*  draw, burn (414, 441)                                           */
/* ---------------------------------------------------------------- */

const draw: StepHandler<DrawStep> = {
  run: (draft, step, env) => {
    const seat = seatOf(draft as GameState, env, step.who);
    const count = countOf(draft as GameState, step.amount, env.evalCtx, 0);
    const events: GameEvent[] = [];
    const cards = drawCards(draft, seat, count, env.ctx.rules, events);
    if (cards.length > 0) env.ctx.events.push({ kind: "drew", seat, cards });
    env.ctx.events.push(...events);
    return done(cards);
  },
};

const burn: StepHandler<BurnStep> = {
  run: (draft, step, env) => {
    const seat = seatOf(draft as GameState, env, step.who);
    const count = countOf(draft as GameState, step.amount, env.evalCtx, 0);
    if (count <= 0) return done([]);
    const events: GameEvent[] = [];
    const taken = perform(
      draft,
      { kind: "takeFromMainDeck", seat, count, to: "trash" },
      { rules: env.ctx.rules, events },
    )
      .filter((step) => step.event.kind === "takeFromMainDeck" && step.event.to === "trash")
      .flatMap((step) => step.cards);
    // A Burn Out recycles the trash (432.2.b): only what is still there was burned to stay.
    const trash = draft.players[seat].trash;
    const cards = taken.filter((id) => trash.includes(id));
    if (taken.length > 0) env.ctx.events.push({ kind: "burned", seat, cards: taken });
    env.ctx.events.push(...events);
    return { did: taken.length > 0, value: cards };
  },
};

/* ---------------------------------------------------------------- */
/*  discard (423)                                                   */
/* ---------------------------------------------------------------- */

function discardCards(
  draft: Draft<GameState>,
  seat: Seat,
  cards: readonly CardInstanceId[],
  random: boolean,
  env: StepEnv,
): StepOutcome {
  const moved = cards.map((id) => moveCard(draft, id, { zone: "trash", seat }));
  if (moved.length > 0) env.ctx.events.push({ kind: "discarded", seat, cards: moved, random });
  return done(moved);
}

const discard: StepHandler<DiscardStep> = {
  run: (draft, step, env) => {
    if (step.target !== undefined) {
      const cards = selected(draft as GameState, step.target, env);
      const seat =
        step.who !== undefined
          ? seatOf(draft as GameState, env, step.who)
          : (draft.cards[cards[0]!]?.owner ?? env.frame.controller);
      const hand = draft.players[seat].hand;
      const inHand = cards.filter((id) => hand.includes(id));
      if (inHand.length === 0) return done([]);
      return discardCards(draft, seat, inHand, false, env);
    }
    if (step.amount === undefined) throw new InternalEngineError("discard needs an amount");
    const seat = seatOf(draft as GameState, env, step.who);
    const hand = draft.players[seat].hand;
    const options =
      step.filter === undefined
        ? [...hand]
        : objectsMatching(draft as GameState, { ...step.filter, zone: "hand" }, env.evalCtx).filter(
            (id) => hand.includes(id),
          );
    const { min, max } = chooseRange(draft as GameState, step.amount, env.evalCtx, options.length);
    if (step.random) {
      // At random: as many as the amount allows, drawn with the match rng (no one chooses).
      const pool = [...options];
      const picked: CardInstanceId[] = [];
      for (let i = 0; i < Math.min(max, pool.length); i += 1) {
        const roll = nextInt(draft.rng, pool.length);
        draft.rng = roll.rng;
        picked.push(pool.splice(roll.value, 1)[0]!);
      }
      return discardCards(draft, seat, picked, true, env);
    }
    // 423.1.a: the player who discards chooses.
    return { ask: { kind: "chooseObjects", options, min, max }, seat };
  },
  resume: (draft, step, answer, env) =>
    discardCards(draft, seatOf(draft as GameState, env, step.who), ids(answer), false, env),
};

/* ---------------------------------------------------------------- */
/*  recycle (417)                                                   */
/* ---------------------------------------------------------------- */

/** The cards still to order, as owner + deck groups of two or more (417.5.a). */
function recycleGroups(
  state: GameState,
  cards: readonly CardInstanceId[],
  env: StepEnv,
): CardInstanceId[][] {
  const groups = new Map<string, CardInstanceId[]>();
  for (const id of cards) {
    const instance = state.cards[id]!;
    const rune = env.ctx.defs[instance.defId]?.type === "rune";
    const key = `${instance.owner}:${rune ? "rune" : "main"}`;
    groups.set(key, [...(groups.get(key) ?? []), id]);
  }
  return [...groups.values()];
}

/**
 * Ask the owner of the next group with two or more cards for its order, or
 * recycle everything in the orders chosen (`ordered`, by group).
 */
function recycleNext(
  draft: Draft<GameState>,
  groups: CardInstanceId[][],
  ordered: CardInstanceId[][],
  env: StepEnv,
): StepOutcome {
  const next = groups[ordered.length];
  if (next !== undefined) {
    if (next.length < 2) return recycleNext(draft, groups, [...ordered, next], env);
    return {
      ask: { kind: "orderItems", items: next },
      seat: draft.cards[next[0]!]!.owner,
      memo: { stage: "order", groups, ordered },
    };
  }
  const fromBoard = ordered.flat().some((id) => isOnBoard(draft as GameState, id));
  const moved: CardInstanceId[] = [];
  for (const group of ordered) {
    if (group.length === 0) continue;
    const owner = draft.cards[group[0]!]!.owner;
    const renewed = recycleInOrder(draft, owner, group, env.ctx.defs, env.ctx.events);
    moved.push(...renewed);
    env.ctx.events.push({ kind: "recycled", seat: owner, count: renewed.length });
  }
  leftBoard(draft, fromBoard);
  return doneMoved(draft, moved);
}

const recycle: StepHandler<RecycleStep> = {
  run: (draft, step, env) =>
    selectThen(draft, step, env, (cards) =>
      recycleNext(draft, recycleGroups(draft as GameState, cards, env), [], env),
    ),
  resume: (draft, _step, answer, env, memo) => {
    if (memo === null) {
      return recycleNext(draft, recycleGroups(draft as GameState, ids(answer), env), [], env);
    }
    const saved = memoOf(memo);
    const groups = (saved.groups as DecisionValue[]).map(ids);
    const ordered = (saved.ordered as DecisionValue[]).map(ids);
    return recycleNext(draft, groups, [...ordered, ids(answer)], env);
  },
};

/* ---------------------------------------------------------------- */
/*  banish, returnToHand (428)                                      */
/* ---------------------------------------------------------------- */

function moveEach(
  draft: Draft<GameState>,
  cards: readonly CardInstanceId[],
  zone: "banishment" | "hand",
  env: StepEnv,
): StepOutcome {
  let fromBoard = false;
  const moved: CardInstanceId[] = [];
  for (const card of cards) {
    if (!Object.hasOwn(draft.cards, card)) continue;
    const owner = draft.cards[card]!.owner;
    fromBoard ||= isOnBoard(draft as GameState, card);
    const id = moveCard(
      draft,
      card,
      { zone, seat: owner },
      {
        events: env.ctx.events,
        onArrival: (id) =>
          env.ctx.events.push(
            zone === "banishment"
              ? {
                  kind: "banished",
                  card,
                  owner,
                  banishedId: id,
                  by: env.frame.controller,
                }
              : { kind: "returnedToHand", card, owner, handId: id },
          ),
      },
    );
    moved.push(id);
  }
  leftBoard(draft, fromBoard);
  return doneMoved(draft, moved);
}

const banish: StepHandler<BanishStep> = {
  run: (draft, step, env) =>
    selectThen(draft, step, env, (cards) => moveEach(draft, cards, "banishment", env)),
  resume: (draft, _step, answer, env) => moveEach(draft, ids(answer), "banishment", env),
};

const returnToHand: StepHandler<ReturnToHandStep> = {
  run: (draft, step, env) =>
    selectThen(draft, step, env, (cards) => moveEach(draft, cards, "hand", env)),
  resume: (draft, _step, answer, env) => moveEach(draft, ids(answer), "hand", env),
};

/* ---------------------------------------------------------------- */
/*  reveal, look (425)                                              */
/* ---------------------------------------------------------------- */

/** The top `amount` cards of `who`'s Main Deck. */
function topOf(draft: Draft<GameState>, step: { who?: PlayerExpr; amount: Amount }, env: StepEnv) {
  const seat = seatOf(draft as GameState, env, step.who);
  const deck = draft.players[seat].mainDeck;
  const count = countOf(draft as GameState, step.amount, env.evalCtx, deck.length);
  return { seat, cards: deck.slice(0, count) as CardInstanceId[] };
}

const reveal: StepHandler<RevealStep> = {
  run: (draft, step, env) => {
    let cards: CardInstanceId[];
    if (step.target !== undefined) {
      cards = selected(draft as GameState, step.target, env);
    } else if (step.amount !== undefined) {
      cards = topOf(draft, { ...step, amount: step.amount }, env).cards;
    } else {
      throw new InternalEngineError("reveal needs a target or an amount");
    }
    const shown: CardInstanceId[] = [];
    const events: GameEvent[] = [];
    for (const card of cards) {
      const executed = perform(
        draft,
        { kind: "reveal", card, seat: env.frame.controller },
        { ...env.ctx, events },
      );
      shown.push(
        ...executed.filter(({ event }) => event.kind === "reveal").flatMap(({ cards }) => cards),
      );
    }
    if (shown.length > 0) {
      for (const viewer of ["p1", "p2"] as const) markSeen(draft, shown, viewer);
    }
    // Keep a single Reveal log entry for consecutive cards revealed by this action.
    const combined: GameEvent[] = [];
    for (const event of events) {
      const previous = combined.at(-1);
      if (
        event.kind === "revealed" &&
        previous?.kind === "revealed" &&
        event.seat === previous.seat
      ) {
        combined[combined.length - 1] = {
          ...previous,
          cards: [...previous.cards, ...event.cards],
          defIds: [...previous.defIds, ...event.defIds],
        };
      } else {
        combined.push(event);
      }
    }
    env.ctx.events.push(...combined);
    return done(shown);
  },
};

const look: StepHandler<LookStep> = {
  run: (draft, step, env) => {
    const { seat, cards } = topOf(draft, step, env);
    markSeen(draft, cards, env.frame.controller);
    if (cards.length > 0) {
      env.ctx.events.push({
        kind: "looked",
        seat: env.frame.controller,
        owner: seat,
        count: cards.length,
      });
    }
    return done(cards);
  },
};

/* ---------------------------------------------------------------- */
/*  predict (437)                                                   */
/* ---------------------------------------------------------------- */

const predict: StepHandler<PredictStep> = {
  run: (draft, step, env) => {
    const { cards } = topOf(draft, step, env);
    if (cards.length === 0) return done([]);
    // 437.1.a: which to recycle (any number of them).
    return {
      ask: { kind: "chooseObjects", options: cards, min: 0, max: cards.length },
      memo: { stage: "recycle", top: cards },
    };
  },
  resume: (draft, _step, answer, env, memo): StepOutcome => {
    const saved = memoOf(memo);
    const top = ids(saved.top!);
    switch (saved.stage) {
      case "recycle": {
        const recycled = ids(answer);
        // 417.5.a: the recycled cards go to the bottom in the order chosen.
        return {
          ask: { kind: "orderItems", items: recycled },
          memo: { stage: "bottom", top },
        };
      }
      case "bottom": {
        const bottom = ids(answer);
        const kept = top.filter((id) => !bottom.includes(id));
        return {
          ask: { kind: "orderItems", items: kept },
          memo: { stage: "top", top, bottom },
        };
      }
      case "top": {
        const bottom = ids(saved.bottom!);
        const kept = ids(answer);
        const seat = env.frame.controller;
        const deck = draft.players[seat].mainDeck;
        if (!top.every((id, i) => deck[i] === id)) {
          throw new InternalEngineError("predict: the top of the deck changed while choosing");
        }
        // The kept cards stay in the Main Deck (no new object), in the order chosen.
        deck.splice(0, top.length, ...kept, ...bottom);
        const moved = recycleInOrder(draft, seat, bottom, env.ctx.defs);
        if (moved.length > 0) env.ctx.events.push({ kind: "recycled", seat, count: moved.length });
        env.ctx.events.push({
          kind: "predicted",
          seat,
          count: top.length,
          recycled: moved.length,
        });
        return { did: true, value: moved };
      }
      default:
        throw new InternalEngineError(`predict: unknown stage ${String(saved.stage)}`);
    }
  },
};

/** The zone step handlers, built into `STEP_HANDLERS`. */
export const ZONE_STEP_HANDLERS: Readonly<Record<string, StepHandler>> = Object.freeze({
  draw: draw as StepHandler,
  discard: discard as StepHandler,
  recycle: recycle as StepHandler,
  banish: banish as StepHandler,
  returnToHand: returnToHand as StepHandler,
  reveal: reveal as StepHandler,
  look: look as StepHandler,
  predict: predict as StepHandler,
  burn: burn as StepHandler,
});
