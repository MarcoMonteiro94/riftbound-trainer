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

import { current, type Draft } from "immer";
import { locateCard, markSeen } from "../../zones";
import { isOnBoard } from "../../damage";
import { drawCards, recycledEvent, recycleInOrder } from "../../deck";
import { InternalEngineError } from "../../errors";
import { removeEffectsOffBoard } from "../../layers";
import { markCleanup } from "../../cleanup";
import { trashZoneFor } from "../../trash";
import { hasScriptReplacement, perform } from "../../replacement";
import { nextInt, shuffle } from "../../rng";
import type {
  CardInstanceId,
  DecisionValue,
  GameEvent,
  GameState,
  Location,
  Seat,
} from "../../types";
import { cardInstanceId } from "../../types";
import { moveCard } from "../../zones";
import { locationOf } from "../../query";
import type { Amount, BoundRef } from "../amount";
import type { PlayerExpr } from "../condition";
import {
  evaluateAmount,
  matchesFilter,
  objectsMatching,
  seatOfPlayer,
  type EvalContext,
} from "../evaluate";
import type { ObjectFilter } from "../filter";
import { frameChooses } from "../chooses";
import type { StepEnv, StepHandler, StepOutcome } from "../interpreter";
import type { ObjectRef } from "./status";
import type { TargetCount } from "../targets";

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
  /** "Discards their hand": discard every card in hand, no choice (423). */
  readonly allHand?: true;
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
  /** Bind the first banished object's Location before it leaves (Temporal Breach). */
  readonly bindLocation?: string;
  /** Bind each banished object's Location before it leaves, by its new id (`bindLocations`). */
  readonly bindLocations?: string;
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
 * "Reveal the top rune of your Rune Deck, then recycle it": reveals it to
 * every player, recycles it to the bottom of its owner's Rune Deck (417), and
 * binds its domain (a string, "" when the Rune Deck is empty) so a condition
 * can branch on it.
 */
export interface RevealTopRuneStep {
  readonly kind: "revealTopRune";
  readonly who?: PlayerExpr;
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

/**
 * Choose cards among those the controller has looked at (`look`,
 * `revealUntil`), respecting the projection: only cards seen by the chooser
 * are offered. `from` is the binding written by `look` (or omitted to read the
 * cards of `who`'s Main Deck the chooser has seen). The chosen cards stay in
 * the deck until moved by `moveLooked` or played by `playCardFrom`.
 */
export interface ChooseFromLookedStep {
  readonly kind: "chooseFromLooked";
  readonly from?: BoundRef;
  readonly who?: PlayerExpr;
  readonly chooser?: PlayerExpr;
  readonly filter?: ObjectFilter;
  readonly count?: TargetCount;
  /** What happens to the picked cards next; the question carries it to the player and the bot. */
  readonly action?: "play" | "draw";
  readonly bind: string;
}

/**
 * Move looked cards to a hand, to their owner's Trash or to the top/bottom of
 * their owner's Main Deck (417.5.a: when several go in an order, their owner
 * chooses it). Only cards the controller has seen in a Main Deck are eligible;
 * moving renews the objects (124). `reveal` makes the moved cards public before
 * they leave the deck (Fate Weaver, Rift Herald); moving to hand emits `drew`;
 * moving to the Trash puts exactly the chosen looked cards there (no Burn Out).
 */
export interface MoveLookedStep {
  readonly kind: "moveLooked";
  readonly target: ObjectRef;
  readonly to: "hand" | "top" | "bottom" | "trash";
  readonly reveal?: boolean;
  readonly bind?: string;
}

/**
 * Put a card (or cards) on the top or bottom of its owner's Main Deck (Keeper's
 * Verdict, Altar of Memories). With `amount`, the chooser picks among the
 * matching cards; with `position: "chosen"`, the chooser picks the top or the
 * bottom. Multiple cards go in their owner's order (417.5.a).
 */
export interface PutOnDeckStep {
  readonly kind: "putOnDeck";
  readonly target: ObjectRef;
  readonly amount?: Amount;
  readonly position?: "top" | "bottom" | "chosen";
  readonly chooser?: PlayerExpr;
  readonly bind?: string;
}

/**
 * Put cards into their owner's Trash from wherever they are (Jhin - Virtuoso:
 * "put each in its trash"). With `amount`, the controller chooses among the
 * matching cards. Moving renews the objects (124).
 */
export interface PutInTrashStep {
  readonly kind: "putInTrash";
  readonly target: ObjectRef;
  readonly amount?: Amount;
  readonly bind?: string;
}

/**
 * 425: reveal cards from the top of `who`'s Main Deck until one matches
 * `filter` (the rest are revealed too when none matches). `bind` names the
 * matching card; `rest` says what happens to the others (`leave` keeps them
 * on top, `recycle` puts them on the bottom in their owner's order, `shuffle`
 * shuffles them back into the deck, `trash` puts them in the trash).
 */
export interface RevealUntilStep {
  readonly kind: "revealUntil";
  readonly who?: PlayerExpr;
  readonly filter: ObjectFilter;
  readonly rest?: "leave" | "recycle" | "shuffle" | "trash";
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
    revealTopRune: RevealTopRuneStep;
    predict: PredictStep;
    burn: BurnStep;
    chooseFromLooked: ChooseFromLookedStep;
    moveLooked: MoveLookedStep;
    putOnDeck: PutOnDeckStep;
    putInTrash: PutInTrashStep;
    revealUntil: RevealUntilStep;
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
function leftBoard(draft: Draft<GameState>, any: boolean, events?: GameEvent[]): void {
  if (!any) return;
  removeEffectsOffBoard(draft, (id) => isOnBoard(draft as GameState, id), events);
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
  step: { readonly kind: string; readonly target: ObjectRef; readonly amount?: Amount },
  env: StepEnv,
  act: (cards: CardInstanceId[]) => StepOutcome,
): StepOutcome {
  const options = selected(draft as GameState, step.target, env);
  if (step.amount === undefined) return act(options);
  const { min, max } = chooseRange(draft as GameState, step.amount, env.evalCtx, options.length);
  return { ask: { kind: "chooseObjects", options, min, max, action: step.kind } };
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
  const zone = trashZoneFor(draft as GameState, env.ctx.defs, env.ctx.rules.effectProviders, seat);
  const moved = cards.map((id) => moveCard(draft, id, { zone, seat }));
  if (moved.length > 0) env.ctx.events.push({ kind: "discarded", seat, cards: moved, random });
  return done(moved);
}

const discard: StepHandler<DiscardStep> = {
  run: (draft, step, env) => {
    if (step.allHand === true) {
      const seat = seatOf(draft as GameState, env, step.who);
      return discardCards(draft, seat, [...draft.players[seat].hand], false, env);
    }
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
    return { ask: { kind: "chooseObjects", options, min, max, action: "discard" }, seat };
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
    env.ctx.events.push(recycledEvent(draft, owner, renewed));
  }
  leftBoard(draft, fromBoard, env.ctx.events);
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
  onMove?: (from: CardInstanceId, to: CardInstanceId) => void,
): StepOutcome {
  let fromBoard = false;
  const moved: CardInstanceId[] = [];
  for (const card of cards) {
    if (!Object.hasOwn(draft.cards, card)) continue;
    const owner = draft.cards[card]!.owner;
    fromBoard ||= isOnBoard(draft as GameState, card);
    if (
      zone === "hand" &&
      hasScriptReplacement(draft as GameState, env.ctx.defs, "wouldReturnToHand")
    ) {
      const executed = perform(
        draft,
        {
          kind: "wouldReturnToHand",
          card,
          owner,
          by: env.frame.controller,
          sourceId: env.frame.source,
          ...(env.frame.sourceType === undefined ? {} : { sourceType: env.frame.sourceType }),
          chooses: frameChooses(env.frame, card),
        },
        { rules: env.ctx.rules, defs: env.ctx.defs, events: env.ctx.events },
      );
      const survives = executed.some(({ event }) => event.kind === "wouldReturnToHand");
      if (!survives || !Object.hasOwn(draft.cards, card)) continue;
    }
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
    onMove?.(card, id);
    moved.push(id);
  }
  leftBoard(draft, fromBoard, env.ctx.events);
  return doneMoved(draft, moved);
}

function banishCards(
  draft: Draft<GameState>,
  step: BanishStep,
  cards: readonly CardInstanceId[],
  env: StepEnv,
): StepOutcome {
  const bound: Location | null =
    step.bindLocation !== undefined && cards[0] !== undefined
      ? locationOf(draft as GameState, cards[0])
      : null;
  const before =
    step.bindLocations === undefined
      ? null
      : new Map(
          cards.map((card): [CardInstanceId, Location | null] => [
            card,
            locationOf(draft as GameState, card),
          ]),
        );
  const perCard: Record<string, Location> = {};
  const outcome = moveEach(
    draft,
    cards,
    "banishment",
    env,
    before === null
      ? undefined
      : (from, to) => {
          const location = before.get(from);
          if (location !== null && location !== undefined) perCard[to] = location;
        },
  );
  let next = outcome;
  if (bound !== null && step.bindLocation !== undefined) {
    next = { ...next, locations: { [step.bindLocation]: bound } };
  }
  if (step.bindLocations !== undefined) {
    next = { ...next, cardLocations: { [step.bindLocations]: perCard } };
  }
  return next;
}

const banish: StepHandler<BanishStep> = {
  run: (draft, step, env) =>
    selectThen(draft, step, env, (cards) => banishCards(draft, step, cards, env)),
  resume: (draft, step, answer, env) => banishCards(draft, step, ids(answer), env),
};

const returnToHand: StepHandler<ReturnToHandStep> = {
  run: (draft, step, env) =>
    selectThen(draft, step, env, (cards) => moveEach(draft, cards, "hand", env)),
  resume: (draft, _step, answer, env) => moveEach(draft, ids(answer), "hand", env),
};

/* ---------------------------------------------------------------- */
/*  putInTrash                                                      */
/* ---------------------------------------------------------------- */

function putInTrashCards(
  draft: Draft<GameState>,
  cards: readonly CardInstanceId[],
  env: StepEnv,
): StepOutcome {
  let fromBoard = false;
  const moved: CardInstanceId[] = [];
  for (const card of cards) {
    if (!Object.hasOwn(draft.cards, card)) continue;
    const owner = draft.cards[card]!.owner;
    fromBoard ||= isOnBoard(draft as GameState, card);
    const zone = trashZoneFor(
      draft as GameState,
      env.ctx.defs,
      env.ctx.rules.effectProviders,
      owner,
    );
    moved.push(moveCard(draft, card, { zone, seat: owner }, { events: env.ctx.events }));
  }
  leftBoard(draft, fromBoard, env.ctx.events);
  return doneMoved(draft, moved);
}

const putInTrash: StepHandler<PutInTrashStep> = {
  run: (draft, step, env) =>
    selectThen(draft, step, env, (cards) => putInTrashCards(draft, cards, env)),
  resume: (draft, _step, answer, env) => putInTrashCards(draft, ids(answer), env),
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

/** Keep a single Reveal log entry for consecutive cards revealed by one action. */
export function combineRevealedEvents(events: readonly GameEvent[]): GameEvent[] {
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
  return combined;
}

const reveal: StepHandler<RevealStep> = {
  run: (draft, step, env) => {
    if (step.target !== undefined) {
      const cards = selected(draft as GameState, step.target, env);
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
      env.ctx.events.push(...combineRevealedEvents(events));
      return done(shown);
    }
    if (step.amount === undefined) {
      throw new InternalEngineError("reveal needs a target or an amount");
    }
    const seat = seatOf(draft as GameState, env, step.who);
    const count = countOf(
      draft as GameState,
      step.amount,
      env.evalCtx,
      draft.players[seat].mainDeck.length,
    );
    if (count <= 0) return done([]);
    const executed = perform(
      draft,
      { kind: "revealFromDeck", seat: env.frame.controller, owner: seat, count },
      env.ctx,
    );
    const shown = executed
      .filter(({ event }) => event.kind === "revealFromDeck")
      .flatMap(({ cards }) => cards);
    return done(shown);
  },
};

const revealTopRune: StepHandler<RevealTopRuneStep> = {
  run: (draft, step, env) => {
    const state = draft as GameState;
    const seat = seatOf(state, env, step.who);
    const top = draft.players[seat].runeDeck[0];
    if (top === undefined) return { did: false, value: "" };
    const defId = draft.cards[top]!.defId;
    const domain = env.ctx.defs[defId]?.domains[0] ?? "";
    perform(draft, { kind: "reveal", card: top, seat: env.frame.controller }, env.ctx);
    for (const viewer of ["p1", "p2"] as const) markSeen(draft, [top], viewer);
    const recycled = recycleInOrder(draft, seat, [top], env.ctx.defs, env.ctx.events);
    if (recycled.length > 0) env.ctx.events.push(recycledEvent(draft, seat, recycled));
    return { did: true, value: domain };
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
        cards,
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
      ask: {
        kind: "chooseObjects",
        options: cards,
        min: 0,
        max: cards.length,
        action: "recycle",
      },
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
        if (moved.length > 0) env.ctx.events.push(recycledEvent(draft, seat, moved));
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

/* ---------------------------------------------------------------- */
/*  looked cards: choose, move, put on deck, reveal until (E8, #300) */
/* ---------------------------------------------------------------- */

function boundObjects(env: StepEnv, name: string): CardInstanceId[] {
  const value = env.evalCtx.bindings[name];
  if (value === undefined) throw new InternalEngineError(`${name} is not bound`);
  if (typeof value === "number" || typeof value === "string") {
    throw new InternalEngineError(`${name} is not bound to objects`);
  }
  return [...value];
}

function choiceRange(count: TargetCount, available: number): { min: number; max: number } {
  if (count === "anyNumber") return { min: 0, max: available };
  if ("upTo" in count) return { min: 0, max: Math.min(count.upTo, available) };
  const exact = Math.min(count.exact, available);
  return { min: exact, max: exact };
}

const chooseFromLooked: StepHandler<ChooseFromLookedStep> = {
  run: (draft, step, env) => {
    const state = draft as GameState;
    const owner = seatOf(draft as GameState, env, step.who ?? "you");
    const chooser = seatOf(draft as GameState, env, step.chooser ?? "you");
    let pool: CardInstanceId[];
    if (step.from !== undefined) {
      pool = boundObjects(env, step.from.bound);
    } else {
      pool = state.players[owner].mainDeck.filter(
        (id) => state.cards[id]?.seenBy?.includes(chooser) === true,
      );
    }
    const options = pool.filter((id) => {
      const card = Object.hasOwn(state.cards, id) ? state.cards[id] : undefined;
      if (!card) return false;
      const where = locateCard(state, id);
      if (where === null || where.zone !== "mainDeck" || where.seat !== owner) return false;
      // Privacy: only what the chooser has seen can be chosen.
      if (card.seenBy?.includes(chooser) !== true) return false;
      if (step.filter === undefined) return true;
      return matchesFilter(state, id, step.filter, env.evalCtx, { anyZone: true });
    });
    const { min, max } = choiceRange(step.count ?? { exact: 1 }, options.length);
    if (options.length === 0 || max === 0) return { did: false, value: [] };
    const { action } = step;
    return {
      ask: { kind: "chooseObjects", options, min, max, ...(action && { action }) },
      seat: chooser,
    };
  },
  resume: (_draft, _step, answer) => {
    const chosen = ids(answer);
    return { did: chosen.length > 0, value: chosen };
  },
};

/**
 * 425: reveal `cards` (from a Main Deck) to every player. Each card is a
 * `reveal` event through the replacement pipeline (`perform`), so "as I'm
 * revealed from your deck" effects apply (Undertitan, 369.1); a reveal that
 * replaces the event (`skip`) shows nothing. The consecutive `revealed` events
 * are combined into one log entry.
 */
function revealCards(
  draft: Draft<GameState>,
  cards: readonly CardInstanceId[],
  seat: Seat,
  env: StepEnv,
): void {
  if (cards.length === 0) return;
  const shown: CardInstanceId[] = [];
  const events: GameEvent[] = [];
  for (const card of cards) {
    if (!Object.hasOwn(draft.cards, card)) continue;
    const executed = perform(draft, { kind: "reveal", card, seat }, { ...env.ctx, events });
    shown.push(
      ...executed
        .filter(({ event }) => event.kind === "reveal")
        .flatMap(({ cards: revealed }) => revealed),
    );
  }
  if (shown.length > 0) {
    for (const viewer of ["p1", "p2"] as const) markSeen(draft, shown, viewer);
  }
  env.ctx.events.push(...combineRevealedEvents(events));
}

function sameOwner(draft: Draft<GameState>, cards: readonly CardInstanceId[]): Seat {
  const owner = draft.cards[cards[0]!]!.owner;
  for (const id of cards) {
    if (draft.cards[id]!.owner !== owner) {
      throw new InternalEngineError("A deck step needs cards of one owner");
    }
  }
  return owner;
}

function placeOnDeck(
  draft: Draft<GameState>,
  cards: readonly CardInstanceId[],
  position: "top" | "bottom",
  env: StepEnv,
): StepOutcome {
  const owner = sameOwner(draft, cards);
  const order = position === "top" ? [...cards].reverse() : [...cards];
  const moved: CardInstanceId[] = [];
  for (const id of order) {
    if (!Object.hasOwn(draft.cards, id)) continue;
    moved.push(
      moveCard(draft, id, { zone: "mainDeck", seat: owner, position }, { events: env.ctx.events }),
    );
  }
  return doneMoved(draft, moved);
}

interface MoveLookedMemo {
  readonly stage: "order" | "move";
  readonly cards: readonly CardInstanceId[];
  readonly to: "top" | "bottom";
  readonly reveal?: boolean;
}

function moveLookedCards(
  draft: Draft<GameState>,
  cards: readonly CardInstanceId[],
  to: "hand" | "top" | "bottom" | "trash",
  env: StepEnv,
  reveal = false,
): StepOutcome {
  if (cards.length === 0) return { did: false, value: [] };
  const owner = sameOwner(draft, cards);
  if (reveal) revealCards(draft, cards, env.frame.controller, env);
  if (to === "hand" || to === "trash") {
    const moved: CardInstanceId[] = [];
    for (const id of cards) {
      if (!Object.hasOwn(draft.cards, id)) continue;
      moved.push(moveCard(draft, id, { zone: to, seat: owner }, { events: env.ctx.events }));
    }
    if (moved.length > 0) {
      env.ctx.events.push(
        to === "hand"
          ? { kind: "drew", seat: owner, cards: moved }
          : { kind: "discarded", seat: owner, cards: moved, random: false },
      );
    }
    return doneMoved(draft, moved);
  }
  return placeOnDeck(draft, cards, to, env);
}

const moveLooked: StepHandler<MoveLookedStep> = {
  run: (draft, step, env) => {
    const state = draft as GameState;
    const cards = selected(state, step.target, env).filter((id) => {
      const card = Object.hasOwn(state.cards, id) ? state.cards[id] : undefined;
      if (!card) return false;
      const where = locateCard(state, id);
      return (
        where !== null &&
        where.zone === "mainDeck" &&
        card.seenBy?.includes(env.frame.controller) === true
      );
    });
    if (cards.length === 0) return { did: false, value: [] };
    if ((step.to === "top" || step.to === "bottom") && cards.length > 1) {
      sameOwner(draft, cards);
      const owner = draft.cards[cards[0]!]!.owner;
      return {
        ask: { kind: "orderItems", items: cards },
        seat: owner,
        memo: {
          stage: "order",
          cards,
          to: step.to,
          ...(step.reveal === true ? { reveal: true } : {}),
        } as unknown as DecisionValue,
      };
    }
    return moveLookedCards(draft, cards, step.to, env, step.reveal === true);
  },
  resume: (draft, step, answer, env, memo) => {
    const saved = memo as unknown as MoveLookedMemo;
    if (saved.stage === "order") {
      if (saved.reveal === true) {
        revealCards(draft, saved.cards, env.frame.controller, env);
      }
      return placeOnDeck(draft, ids(answer), saved.to, env);
    }
    return moveLookedCards(draft, ids(answer), step.to, env, step.reveal === true);
  },
};

interface PutOnDeckMemo {
  readonly stage: "select" | "position" | "order";
  readonly cards?: readonly CardInstanceId[];
  readonly position?: "top" | "bottom";
}

function putOnDeckAdvance(
  draft: Draft<GameState>,
  step: PutOnDeckStep,
  env: StepEnv,
  memo: PutOnDeckMemo,
): StepOutcome {
  const state = current(draft) as GameState;
  const chooser = seatOf(state, env, step.chooser ?? "you");
  const cards = memo.cards ?? [];
  const stage = memo.stage;
  if (stage === "select") {
    const candidates = selected(state, step.target, env);
    const amount = step.amount ?? 1;
    const { min, max } = chooseRange(state, amount, env.evalCtx, candidates.length);
    if (candidates.length === 0 || max === 0) return { did: false, value: [] };
    return {
      ask: { kind: "chooseObjects", options: candidates, min, max, action: "putOnDeck" },
      seat: chooser,
      memo: { stage: "select" } as unknown as DecisionValue,
    };
  }
  if (stage === "position") {
    const position = step.position ?? "top";
    if (position === "chosen") {
      return {
        ask: { kind: "chooseTopOrBottom" },
        seat: chooser,
        memo: { stage: "position", cards } as unknown as DecisionValue,
      };
    }
    return putOnDeckAdvance(draft, step, env, { stage: "order", cards, position });
  }
  if (stage === "order") {
    const position = memo.position ?? "top";
    if (cards.length > 1) {
      sameOwner(draft, cards);
      const owner = draft.cards[cards[0]!]!.owner;
      return {
        ask: { kind: "orderItems", items: cards },
        seat: owner,
        memo: { stage: "order", cards, position } as unknown as DecisionValue,
      };
    }
    const fromBoard = cards.some((id) => isOnBoard(draft as GameState, id));
    const outcome = placeOnDeck(draft, cards, position, env);
    leftBoard(draft, fromBoard, env.ctx.events);
    return outcome;
  }
  // Unreachable: stages are finite.
  return { did: false, value: [] };
}

const putOnDeck: StepHandler<PutOnDeckStep> = {
  run: (draft, step, env) => {
    const state = draft as GameState;
    if (step.amount !== undefined) {
      return putOnDeckAdvance(draft, step, env, { stage: "select" });
    }
    const cards = selected(state, step.target, env);
    if (cards.length === 0) return { did: false, value: [] };
    return putOnDeckAdvance(draft, step, env, { stage: "position", cards });
  },
  resume: (draft, step, answer, env, memo) => {
    const saved = memo as unknown as PutOnDeckMemo;
    if (saved.stage === "select") {
      const cards = ids(answer);
      if (cards.length === 0) return { did: false, value: [] };
      return putOnDeckAdvance(draft, step, env, { stage: "position", cards });
    }
    if (saved.stage === "position") {
      const position = answer === "Bottom" ? "bottom" : "top";
      return putOnDeckAdvance(draft, step, env, {
        stage: "order",
        cards: saved.cards ?? [],
        position,
      });
    }
    if (saved.stage === "order") {
      const ordered = ids(answer);
      const position = saved.position ?? "top";
      const fromBoard = ordered.some((id) => isOnBoard(draft as GameState, id));
      const outcome = placeOnDeck(draft, ordered, position, env);
      leftBoard(draft, fromBoard, env.ctx.events);
      return outcome;
    }
    return { did: false, value: [] };
  },
};

interface RevealUntilMemo {
  readonly stage: "order";
  readonly match: readonly CardInstanceId[];
  readonly rest: readonly CardInstanceId[];
}

function recycleRest(
  draft: Draft<GameState>,
  cards: readonly CardInstanceId[],
  env: StepEnv,
): void {
  if (cards.length === 0) return;
  const owner = sameOwner(draft, cards);
  const moved = recycleInOrder(draft, owner, cards, env.ctx.defs, env.ctx.events);
  env.ctx.events.push(recycledEvent(draft, owner, moved));
}

const revealUntil: StepHandler<RevealUntilStep> = {
  run: (draft, step, env) => {
    const state = draft as GameState;
    const owner = seatOf(state, env, step.who ?? "you");
    const deck = state.players[owner].mainDeck;
    let matchIndex = -1;
    for (let i = 0; i < deck.length; i += 1) {
      if (matchesFilter(state, deck[i]!, step.filter, env.evalCtx, { anyZone: true })) {
        matchIndex = i;
        break;
      }
    }
    const revealed = matchIndex >= 0 ? deck.slice(0, matchIndex + 1) : [...deck];
    const match = matchIndex >= 0 ? [deck[matchIndex]!] : [];
    const rest = matchIndex >= 0 ? deck.slice(0, matchIndex) : [...deck];
    revealCards(draft, revealed, env.frame.controller, env);
    const restMode = step.rest ?? "leave";
    if (rest.length === 0 || restMode === "leave") return done(match);
    if (restMode === "recycle") {
      if (rest.length > 1) {
        return {
          ask: { kind: "orderItems", items: rest },
          seat: owner,
          memo: { stage: "order", match, rest } as unknown as DecisionValue,
        };
      }
      recycleRest(draft, rest, env);
      return done(match);
    }
    if (restMode === "shuffle") {
      const restSet = new Set(rest);
      const remaining = draft.players[owner].mainDeck.filter((id) => !restSet.has(id));
      const shuffled = shuffle(draft.rng, [...remaining, ...rest]);
      draft.rng = shuffled.rng;
      draft.players[owner].mainDeck.splice(
        0,
        draft.players[owner].mainDeck.length,
        ...shuffled.items,
      );
      return done(match);
    }
    // "trash": the revealed cards that did not match go to their owner's trash.
    const moved: CardInstanceId[] = [];
    for (const id of rest) {
      if (!Object.hasOwn(draft.cards, id)) continue;
      moved.push(moveCard(draft, id, { zone: "trash", seat: owner }, { events: env.ctx.events }));
    }
    if (moved.length > 0)
      env.ctx.events.push({ kind: "discarded", seat: owner, cards: moved, random: false });
    return done(match);
  },
  resume: (draft, _step, answer, env, memo) => {
    const saved = memo as unknown as RevealUntilMemo;
    if (saved.stage !== "order") return { did: false, value: [] };
    recycleRest(draft, ids(answer), env);
    return done(saved.match);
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
  revealTopRune: revealTopRune as StepHandler,
  predict: predict as StepHandler,
  burn: burn as StepHandler,
  chooseFromLooked: chooseFromLooked as StepHandler,
  moveLooked: moveLooked as StepHandler,
  putOnDeck: putOnDeck as StepHandler,
  putInTrash: putInTrash as StepHandler,
  revealUntil: revealUntil as StepHandler,
});
