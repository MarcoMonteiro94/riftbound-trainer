/**
 * Status and resource steps: Exhaust (415), Ready (416), Stun (424), Buff
 * (427, 701–705), counters (741–749), XP (728–733), Channel (431) and the
 * steps that create an effect with a duration: `giveMight`, `grantKeyword`
 * (801.3.a) and `double` (433).
 *
 * The state they change is on the instance (`stunned`, `counters`) and on the
 * player (`xp`). A new object (124) has none of it, so counters and Buffs go
 * when the object leaves the board (705, 748) without a rule of their own.
 *
 * The effects go through `addEffect` (#24): `thisTurn` expires in the Ending
 * Special Cleanup and `thisCombat` at the end of the Combat. A Buff is not an
 * effect: `buffProvider` derives the +1 of each Buff (703) at layer 4 from
 * the counters, so the layered Might adds it with no special case.
 *
 * Every step acts on what it can and skips the rest (359.3.e.6); it reports
 * `did: true` when it changed something, and binds the objects it changed
 * (or the amount, for XP).
 */

import type { Draft } from "immer";
import { markCleanup } from "../../cleanup";
import { hasScriptReplacement, perform } from "../../replacement";
import { hasRestriction } from "../../restrictions";
import { healUnits, killUnits, isOnBoard as onBoard } from "../../damage";
import { InternalEngineError } from "../../errors";
import { keywordsOf, keywordValue } from "../../keywords";
import {
  addEffect,
  getMight,
  mightForReference,
  sourceOnBoard,
  thisTurnEnded,
  type EffectProvider,
} from "../../layers";
import {
  type CardInstance,
  type CardInstanceId,
  type ContinuousEffect,
  type GameEvent,
  type GameState,
  type Seat,
} from "../../types";
import { isUnitLike } from "../../types";
import { locateCard } from "../../zones";
import { isDynamicAmount, type Amount, type BoundRef } from "../amount";
import type { PlayerExpr } from "../condition";
import { COST_SPEND_BUFF_BINDING, spendBuffChoices, type CostExpr } from "../cost";
import { EFFECT_DURATIONS, type EffectDuration } from "../duration";
import type { RestrictionAction } from "../effect-ops";
import { empowerTimesOf, evaluateAmount, objectsMatching, seatOfPlayer } from "../evaluate";
import type { ObjectFilter } from "../filter";
import { frameChooses } from "../chooses";
import type { CostPayer, StepEnv, StepHandler, StepOutcome } from "../interpreter";
import type { KeywordId, KeywordInstance } from "../keyword";
import { worksInZone } from "../passives";
import { queueTriggers } from "../triggers";

/* ---------------------------------------------------------------- */
/*  The steps                                                       */
/* ---------------------------------------------------------------- */

/** What a step acts on: the source, what an earlier step bound, or every match. */
export type ObjectRef = "self" | BoundRef | ObjectFilter;

/** The counter type of a Buff (427.1, 702). */
export const BUFF_COUNTER = "buff";
/** A "+1 Might counter": each one is +1 Might while its unit is on the board. */
export const MIGHT_COUNTER = "might";

interface TargetStep {
  readonly target: ObjectRef;
  readonly bind?: string;
}

/** 415: exhaust the targets; an exhausted one stays as it is (415.1.c). */
export interface ExhaustStep extends TargetStep {
  readonly kind: "exhaust";
}

/** 416: ready the targets; a ready one stays as it is (416.1.c). */
export interface ReadyStep extends TargetStep {
  readonly kind: "ready";
}

/** 424: stun the units; a stunned one cannot be stunned again (424.1.a.1). */
export interface StunStep extends TargetStep {
  readonly kind: "stun";
}

export interface EmpowerStep extends TargetStep {
  readonly kind: "empower";
}

export interface DisempowerStep extends TargetStep {
  readonly kind: "disempower";
}

/** 427: buff the units; one that has a Buff gets no other (427.1.b.1). */
export interface BuffStep extends TargetStep {
  readonly kind: "buff";
}

/**
 * 741–744: place `amount` counters of type `counter` on each target. A Buff
 * is not placed this way (it has its own limit, 427.1.b): use `buff`.
 */
export interface AddCounterStep extends TargetStep {
  readonly kind: "addCounter";
  readonly counter: string;
  readonly amount: Amount;
}

/**
 * 747: remove up to `amount` counters of type `counter` (any type when
 * absent) from each target. They cease to exist.
 */
export interface RemoveCounterStep extends TargetStep {
  readonly kind: "removeCounter";
  readonly counter?: string;
  readonly amount: Amount;
}

/**
 * 745, 702.2.b: spend `amount` counters of type `counter` (any type when
 * absent, 745.1.a) from the targets the controller controls (745.2), in
 * target order. All or nothing: with fewer it cannot be done (203.3) and
 * nothing is spent.
 */
export interface SpendCounterStep extends TargetStep {
  readonly kind: "spendCounter";
  readonly counter?: string;
  readonly amount: Amount;
}

/** 730.1: a player (you, by default) gains `amount` XP. */
export interface GainXpStep {
  readonly kind: "gainXp";
  readonly amount: Amount;
  readonly player?: PlayerExpr;
  readonly bind?: string;
}

/**
 * 730.2: you spend `amount` XP. All or nothing: with less XP it cannot be
 * done (203.3) and nothing is spent.
 */
export interface SpendXpStep {
  readonly kind: "spendXp";
  readonly amount: Amount;
  readonly bind?: string;
}

/** 431: a player (you, by default) channels `amount` runes, exhausted if asked (431.2.a). */
export interface ChannelStep {
  readonly kind: "channel";
  readonly amount: Amount;
  readonly exhausted?: boolean;
  readonly player?: PlayerExpr;
  readonly bind?: string;
}

/** "Give +N :rb_might: this turn": a `modifyMight` (layer 4) on each target. */
export interface GiveMightStep extends TargetStep {
  readonly kind: "giveMight";
  /** May be negative ("give -2 :rb_might:"); a bound or counted amount adds. */
  readonly amount: Amount;
  readonly duration: EffectDuration;
  /** "to a minimum of 1 :rb_might:" (479.4.b): the resulting Might never goes below it. */
  readonly min?: number;
  /** "to a maximum of N :rb_might:" (479.4.b). */
  readonly max?: number;
}

/**
 * "Buffs give an additional +N :rb_might: to friendly units this turn": a
 * `buffBonus` effect on the controller's seat, read by `buffProvider` (703).
 */
export interface BuffBonusStep {
  readonly kind: "buffBonus";
  readonly amount: number;
  readonly duration: EffectDuration;
}

/**
 * "Give [Assault] this turn": a `grantKeyword` (layer 3) on each target. With
 * no duration it lasts while the object stays where it is (801.3.a.3): on the
 * board that is `permanent`, since effects on an object that leaves the board
 * go with it (124).
 */
export interface GrantKeywordStep extends TargetStep {
  readonly kind: "grantKeyword";
  readonly keyword: KeywordId;
  readonly value?: KeywordInstance["value"];
  readonly duration?: EffectDuration;
}

/**
 * "Give a friendly unit my keywords": reads the effective keywords of the
 * object `from` names now (`keywordsOf`, printed and granted, minus removed)
 * and grants each of them to `target` for the duration.
 */
export interface GrantKeywordsFromStep extends TargetStep {
  readonly kind: "grantKeywordsFrom";
  readonly from: ObjectRef;
  readonly duration?: EffectDuration;
}

/**
 * "Increase its Might to the Might of another unit this turn": raises each
 * target unit that is below the reference unit's Might by the difference
 * (`modifyMight`, layer 4), keeping the rest of its layers.
 */
export interface RaiseMightToStep extends TargetStep {
  readonly kind: "raiseMightTo";
  readonly to: ObjectRef;
  readonly duration: EffectDuration;
}

/**
 * 433: "double a unit's Might this turn". Increases it by its current value,
 * fixed now (433.1.a): a `modifyMight` of that amount for the duration.
 */
export interface DoubleStep extends TargetStep {
  readonly kind: "double";
  readonly attribute: "might" | "shield";
  readonly duration: EffectDuration;
}

/**
 * "Swap the Might of two units this turn": the targets' current Might values
 * are exchanged as fixed `modifyMight` amounts for the duration (the values
 * are read when the step runs). Exactly two distinct units are needed.
 */
export interface SwapMightStep extends TargetStep {
  readonly kind: "swapMight";
  readonly duration: EffectDuration;
}

/**
 * "Its controller can't play spells this turn": a temporary restriction on a
 * player (363–366), stored through `addEffect` with its own duration.
 */
export interface RestrictPlayerStep {
  readonly kind: "restrictPlayer";
  readonly player?: PlayerExpr;
  readonly action: RestrictionAction;
  readonly duration?: EffectDuration;
}

declare module "../step" {
  interface StepKinds {
    exhaust: ExhaustStep;
    kill: TargetStep & { readonly kind: "kill" };
    heal: TargetStep & { readonly kind: "heal" };
    recall: TargetStep & { readonly kind: "recall" };
    ready: ReadyStep;
    stun: StunStep;
    empower: EmpowerStep;
    disempower: DisempowerStep;
    buff: BuffStep;
    addCounter: AddCounterStep;
    removeCounter: RemoveCounterStep;
    spendCounter: SpendCounterStep;
    gainXp: GainXpStep;
    spendXp: SpendXpStep;
    channel: ChannelStep;
    giveMight: GiveMightStep;
    buffBonus: BuffBonusStep;
    grantKeyword: GrantKeywordStep;
    grantKeywordsFrom: GrantKeywordsFromStep;
    raiseMightTo: RaiseMightToStep;
    double: DoubleStep;
    swapMight: SwapMightStep;
    restrictPlayer: RestrictPlayerStep;
  }
}

/* ---------------------------------------------------------------- */
/*  Reading the state                                               */
/* ---------------------------------------------------------------- */

/** The objects `ref` names that are on the board now, once each, in order. */
export function boardObjects(state: GameState, ref: ObjectRef, env: StepEnv): CardInstanceId[] {
  return referencedObjects(state, ref, env).filter((id) => onBoard(state, id));
}

export function referencedObjects(
  state: GameState,
  ref: ObjectRef,
  env: StepEnv,
): CardInstanceId[] {
  let ids: readonly CardInstanceId[];
  if (ref === "self") {
    ids = env.frame.source === null ? [] : [env.frame.source];
  } else if ("bound" in ref) {
    const { bindings } = env.evalCtx;
    const value = Object.hasOwn(bindings, ref.bound) ? bindings[ref.bound] : undefined;
    if (value === undefined) throw new InternalEngineError(`"${ref.bound}" is not bound`);
    if (typeof value === "number" || typeof value === "string") {
      throw new InternalEngineError(`"${ref.bound}" is not bound to objects`);
    }
    ids = value;
  } else {
    ids = objectsMatching(state, ref, env.evalCtx);
  }
  return [...new Set(ids)].filter((id) => Object.hasOwn(state.cards, id));
}

function isUnit(state: GameState, id: CardInstanceId, env: StepEnv): boolean {
  const def = env.ctx.defs[state.cards[id]!.defId];
  return isUnitLike(state, def, id);
}

/** How many counters of `type` are on `card`. */
export function counterCount(card: CardInstance, type: string): number {
  return card.counters?.[type] ?? 0;
}

/** Whether `card` has a Buff (701). */
export function isBuffed(card: CardInstance): boolean {
  return counterCount(card, BUFF_COUNTER) > 0;
}

/** A player's XP (728). */
export function xpOf(state: GameState, seat: Seat): number {
  return state.players[seat].xp ?? 0;
}

/** A whole, finite, non-negative amount; anything else in an action is an engine bug. */
function wholeAmount(state: GameState, amount: Amount, env: StepEnv, what: string): number {
  const value = evaluateAmount(state, amount, env.evalCtx);
  if (!Number.isInteger(value) || value < 0) {
    throw new InternalEngineError(`${what} needs a whole number, not ${value}`);
  }
  return value;
}

function seatOf(state: GameState, env: StepEnv, player: PlayerExpr | undefined): Seat {
  return player === undefined
    ? env.frame.controller
    : seatOfPlayer(state, env.evalCtx, player, env.ctx.events);
}

const done = (changed: readonly CardInstanceId[]): StepOutcome => ({
  did: changed.length > 0,
  value: changed,
});

/* ---------------------------------------------------------------- */
/*  Counters                                                        */
/* ---------------------------------------------------------------- */

/** Change the counters of `type` on `id` by `delta`, keeping no empty entry. */
function changeCounters(
  draft: Draft<GameState>,
  id: CardInstanceId,
  type: string,
  delta: number,
  spent: boolean,
  env: StepEnv,
): void {
  const card = draft.cards[id]!;
  const next = counterCount(card as CardInstance, type) + delta;
  if (next < 0) throw new InternalEngineError(`${id} has fewer than ${-delta} ${type} counters`);
  const counters = { ...card.counters };
  if (next === 0) delete counters[type];
  else counters[type] = next;
  if (Object.keys(counters).length === 0) delete card.counters;
  else card.counters = counters;
  env.ctx.events.push({
    kind: "countersChanged",
    card: id,
    counter: type,
    added: delta,
    spent,
    by: env.frame.controller,
  });
  // Losing a Buff lowers the Might (703), which may make damage lethal (142.4.b).
  if (type === BUFF_COUNTER || type === MIGHT_COUNTER) markCleanup(draft, "effectsChanged");
}

/**
 * Take up to `amount` counters of `type` (any, in type order, when absent)
 * off `id`. Returns how many went.
 */
function takeCounters(
  draft: Draft<GameState>,
  id: CardInstanceId,
  type: string | undefined,
  amount: number,
  spent: boolean,
  env: StepEnv,
): number {
  const card = draft.cards[id]! as CardInstance;
  const types = type === undefined ? Object.keys(card.counters ?? {}).sort() : [type];
  let taken = 0;
  for (const each of types) {
    const take = Math.min(amount - taken, counterCount(card, each));
    if (take <= 0) continue;
    changeCounters(draft, id, each, -take, spent, env);
    taken += take;
  }
  return taken;
}

function countersOn(card: CardInstance, type: string | undefined): number {
  if (type !== undefined) return counterCount(card, type);
  return Object.values(card.counters ?? {}).reduce((sum, n) => sum + n, 0);
}

/* ---------------------------------------------------------------- */
/*  XP                                                              */
/* ---------------------------------------------------------------- */

/** 730.1: `seat` gains `amount` XP; there is no limit (733). */
export function gainXp(draft: Draft<GameState>, seat: Seat, amount: number, env?: StepEnv): void {
  if (amount <= 0) return;
  draft.players[seat].xp = xpOf(draft as GameState, seat) + amount;
  env?.ctx.events.push({ kind: "xpChanged", seat, amount });
}

/** 203.3: XP can be spent only when the player has all of it. */
export function canSpendXp(state: GameState, seat: Seat, amount: number): boolean {
  return xpOf(state, seat) >= amount;
}

/** 730.2: `seat` spends `amount` XP. Spending XP it does not have is an engine bug. */
export function spendXp(draft: Draft<GameState>, seat: Seat, amount: number, env?: StepEnv): void {
  if (!canSpendXp(draft as GameState, seat, amount)) {
    throw new InternalEngineError(`${seat} cannot spend ${amount} XP`);
  }
  if (amount <= 0) return;
  draft.players[seat].xp = xpOf(draft as GameState, seat) - amount;
  env?.ctx.events.push({ kind: "xpChanged", seat, amount: -amount });
}

/**
 * `base` that also pays the `spendXp` part of a cost (203.3: only with enough
 * XP). The rest of the cost goes to `base`.
 */
export function withXpCosts(base: CostPayer): CostPayer {
  // The cost without its `spendXp` key, for `base`.
  const rest = (cost: CostExpr): CostExpr =>
    Object.fromEntries(Object.entries(cost).filter(([key]) => key !== "spendXp")) as CostExpr;
  return Object.freeze<CostPayer>({
    canPay: (state, cost, payer, env) =>
      canSpendXp(state, payer, cost.spendXp ?? 0) && base.canPay(state, rest(cost), payer, env),
    pay: (draft, cost, payer, env) => {
      spendXp(draft, payer, cost.spendXp ?? 0, env);
      return base.pay(draft, rest(cost), payer, env);
    },
    ...(base.maxAny ? { maxAny: base.maxAny.bind(base) } : {}),
  });
}

/**
 * `base` that also pays `spendBuff` (745): takes one Buff counter off each
 * chosen unit matching the cost's filter (recorded in the frame under
 * `COST_SPEND_BUFF_BINDING`, or the first matching ones when none is).
 */
export function withSpendBuffCosts(base: CostPayer): CostPayer {
  const rest = (cost: CostExpr): CostExpr =>
    Object.fromEntries(Object.entries(cost).filter(([key]) => key !== "spendBuff")) as CostExpr;
  return Object.freeze<CostPayer>({
    canPay: (state, cost, payer, env) => {
      const spec = cost.spendBuff;
      if (spec !== undefined) {
        const count = spec.count ?? 1;
        if (
          count !== "anyNumber" &&
          spendBuffChoices(state, cost, payer, env.evalCtx).length < count
        )
          return false;
      }
      return base.canPay(state, rest(cost), payer, env);
    },
    pay: (draft, cost, payer, env) => {
      const spec = cost.spendBuff;
      if (spec !== undefined) {
        const raw = spec.count ?? 1;
        const options = spendBuffChoices(draft as GameState, cost, payer, env.evalCtx);
        const count = raw === "anyNumber" ? options.length : raw;
        const bound = env.frame.bindings[COST_SPEND_BUFF_BINDING];
        const chosen = Array.isArray(bound) ? bound.filter((id) => options.includes(id)) : null;
        const ids = (chosen ?? options).slice(0, count);
        if (raw !== "anyNumber" && ids.length < count) {
          throw new InternalEngineError(`${payer} has no buff to spend (203.3)`);
        }
        for (const id of ids) {
          const card = draft.cards[id]!;
          const next = counterCount(card as CardInstance, BUFF_COUNTER) - 1;
          const counters = { ...card.counters };
          if (next === 0) delete counters[BUFF_COUNTER];
          else counters[BUFF_COUNTER] = next;
          if (Object.keys(counters).length === 0) delete card.counters;
          else card.counters = counters;
          env.ctx.events.push({
            kind: "countersChanged",
            card: id,
            counter: BUFF_COUNTER,
            added: -1,
            spent: true,
            by: payer,
          });
        }
        markCleanup(draft, "effectsChanged");
      }
      return base.pay(draft, rest(cost), payer, env);
    },
    ...(base.maxAny ? { maxAny: base.maxAny.bind(base) } : {}),
  });
}

/* ---------------------------------------------------------------- */
/*  Effects                                                         */
/* ---------------------------------------------------------------- */

function checkedDuration(duration: string): EffectDuration {
  if (!(EFFECT_DURATIONS as readonly string[]).includes(duration)) {
    throw new InternalEngineError(`No stored effect lasts "${duration}" yet`);
  }
  return duration as EffectDuration;
}

function sourceOf(env: StepEnv, kind: string): CardInstanceId {
  if (env.frame.source === null) throw new InternalEngineError(`${kind} needs a source`);
  return env.frame.source;
}

/**
 * Whether an effect "while the source is on the board" could start now: not
 * when its source already left (it would end at once, like a window that
 * ended before it was generated, 359.3.e.16).
 */
function canStart(state: GameState, env: StepEnv, duration: EffectDuration): boolean {
  if (duration !== "whileSourceOnBoard") return true;
  const source = env.frame.source;
  return source !== null && sourceOnBoard(state, source);
}

/**
 * 703: each Buff on a unit on the board is +1 Might at layer 4. A rule of the
 * game, derived from the counters on every read, never stored; it carries the
 * unit's timestamp (482), like the unit's own passives.
 */
export const buffProvider: EffectProvider = (state) => {
  const buffed: { id: CardInstanceId; count: number }[] = [];
  const mighty: { id: CardInstanceId; count: number }[] = [];
  for (const id of Object.keys(state.cards) as CardInstanceId[]) {
    const card = state.cards[id]!;
    const count = counterCount(card, BUFF_COUNTER);
    const mightCount = counterCount(card, MIGHT_COUNTER);
    if ((count === 0 && mightCount === 0) || !onBoard(state, id)) continue;
    if (count > 0) buffed.push({ id, count });
    if (mightCount > 0) mighty.push({ id, count: mightCount });
  }
  if (buffed.length === 0 && mighty.length === 0) return [];
  buffed.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  let bonusFor: Map<string, number> | undefined;
  for (const effect of state.effects) {
    if (effect.op.kind !== "buffBonus") continue;
    bonusFor ??= new Map();
    if (effect.target === "p1" || effect.target === "p2") {
      for (const id of Object.keys(state.cards) as CardInstanceId[]) {
        if (state.cards[id]!.controller !== effect.target) continue;
        bonusFor.set(id, (bonusFor.get(id) ?? 0) + effect.op.amount);
      }
    } else {
      bonusFor.set(effect.target, (bonusFor.get(effect.target) ?? 0) + effect.op.amount);
    }
  }
  const effects: ContinuousEffect[] = [];
  for (const { id, count } of buffed) {
    // 703: each Buff is +1, plus any "Buffs give an additional +N" effect.
    const amount = 1 + (bonusFor?.get(id) ?? 0);
    for (let i = 0; i < count; i += 1) {
      effects.push({
        id: `buff:${id}:${i}`,
        timestamp: state.cards[id]!.timestamp ?? -1,
        sourceId: id,
        target: id,
        layer: 4,
        op: { kind: "modifyMight", amount },
        duration: "permanent",
      });
    }
  }
  // "+1 Might counter" (Conflicted Conscript, Tryndamere, ...): a plain +1 each, never boosted by buffBonus.
  mighty.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const { id, count } of mighty) {
    for (let i = 0; i < count; i += 1) {
      effects.push({
        id: `mightCounter:${id}:${i}`,
        timestamp: state.cards[id]!.timestamp ?? -1,
        sourceId: id,
        target: id,
        layer: 4,
        op: { kind: "modifyMight", amount: 1 },
        duration: "permanent",
      });
    }
  }
  return effects;
};

/* ---------------------------------------------------------------- */
/*  Handlers                                                        */
/* ---------------------------------------------------------------- */

/** Set a ready/exhausted state on each target that does not have it yet. */
function exhaustOrReady(exhausted: boolean): StepHandler<ExhaustStep | ReadyStep> {
  return {
    run: (draft, step, env) => {
      // Legends live in the Legend Zone, outside `isOnBoard`; they can be exhausted/readied too.
      const state = draft as GameState;
      const targets = referencedObjects(state, step.target, env).filter((id) => {
        if (onBoard(state, id)) return true;
        const where = locateCard(state, id);
        // A token played by the effect resolving now waits on the Chain #1390.
        return (
          where?.zone === "legendZone" ||
          (where?.zone === "chain" && draft.cards[id]!.token === true)
        );
      });
      const changed = targets.filter(
        (id) =>
          draft.cards[id]!.exhausted !== exhausted &&
          (exhausted ||
            !hasRestriction(
              draft as GameState,
              env.ctx.defs,
              id,
              "ready",
              env.ctx.rules.effectProviders,
              env.frame.sourceType === undefined ? {} : { sourceType: env.frame.sourceType },
            )),
      );
      for (const id of changed) {
        draft.cards[id]!.exhausted = exhausted;
        env.ctx.events.push({
          kind: exhausted ? "exhausted" : "readied",
          card: id,
          by: env.frame.controller,
        });
      }
      if (changed.length > 0) markCleanup(draft, "statusChange");
      return done(changed);
    },
  };
}

const stun: StepHandler<StunStep> = {
  run: (draft, step, env) => {
    const candidates = boardObjects(draft as GameState, step.target, env).filter(
      (id) => isUnit(draft as GameState, id, env) && draft.cards[id]!.stunned !== true,
    );
    if (!hasScriptReplacement(draft as GameState, env.ctx.defs, "wouldStun")) {
      for (const id of candidates) {
        draft.cards[id]!.stunned = true;
        env.ctx.events.push({ kind: "stunned", unit: id, by: env.frame.controller });
      }
      if (candidates.length > 0) markCleanup(draft, "statusChange");
      return done(candidates);
    }
    const changed: CardInstanceId[] = [];
    for (const id of candidates) {
      const executed = perform(
        draft,
        {
          kind: "wouldStun",
          unit: id,
          by: env.frame.controller,
          ...(env.frame.sourceType === undefined ? {} : { sourceType: env.frame.sourceType }),
          chooses: frameChooses(env.frame, id),
        },
        { rules: env.ctx.rules, defs: env.ctx.defs, events: env.ctx.events },
      );
      changed.push(
        ...executed.filter(({ event }) => event.kind === "wouldStun").flatMap(({ cards }) => cards),
      );
    }
    return done(changed);
  },
};

const changeEmpowered: StepHandler<EmpowerStep | DisempowerStep> = {
  run: (draft, step, env) => {
    const empower = step.kind === "empower";
    const state = draft as GameState;
    const limitOf = (id: CardInstanceId): number => {
      const defId = state.cards[id]?.defId;
      const def = defId === undefined ? undefined : env.ctx.defs[defId];
      return def?.empowerLimit ?? 1;
    };
    const changed = referencedObjects(state, step.target, env).filter((id) => {
      const where = locateCard(state, id);
      if (where === null || !worksInZone(where)) return false;
      const card = draft.cards[id]!;
      if (!empower) return card.empowered === true;
      return empowerTimesOf(state, id) < limitOf(id);
    });
    if (changed.length === 0) return done(changed);
    for (const id of changed) {
      const card = draft.cards[id]!;
      if (empower) {
        const times = empowerTimesOf(state, id) + 1;
        card.empowered = true;
        if (limitOf(id) > 1) card.empowerTimes = times;
      } else {
        delete card.empowered;
        delete card.empowerTimes;
      }
    }
    markCleanup(draft, "statusChange");
    if (empower) {
      const events = changed.map((card): GameEvent => ({
        kind: "becameEmpowered",
        card,
        by: env.frame.controller,
      }));
      env.ctx.events.push(...events);
      // 828.1.d: capture triggers before the next instruction can Disempower or move the object.
      queueTriggers(draft, events, undefined, env.ctx);
    }
    return done(changed);
  },
};

const buff: StepHandler<BuffStep> = {
  run: (draft, step, env) => {
    const state = draft as GameState;
    const changed = boardObjects(state, step.target, env).filter((id) => {
      if (!isUnit(state, id, env)) return false;
      const def = env.ctx.defs[state.cards[id]!.defId];
      return def?.anyNumberOfBuffs === true || !isBuffed(draft.cards[id]! as CardInstance);
    });
    for (const id of changed) changeCounters(draft, id, BUFF_COUNTER, 1, false, env);
    return done(changed);
  },
};

const addCounter: StepHandler<AddCounterStep> = {
  run: (draft, step, env) => {
    if (step.counter === BUFF_COUNTER) {
      throw new InternalEngineError("Buffs are placed with the buff step (427.1.b)");
    }
    const amount = wholeAmount(draft as GameState, step.amount, env, "addCounter");
    if (amount === 0) return { did: false, value: [] };
    const changed = boardObjects(draft as GameState, step.target, env);
    for (const id of changed) changeCounters(draft, id, step.counter, amount, false, env);
    return done(changed);
  },
};

const removeCounter: StepHandler<RemoveCounterStep> = {
  run: (draft, step, env) => {
    const amount = wholeAmount(draft as GameState, step.amount, env, "removeCounter");
    const changed = boardObjects(draft as GameState, step.target, env).filter(
      (id) => takeCounters(draft, id, step.counter, amount, false, env) > 0,
    );
    return done(changed);
  },
};

const spendCounter: StepHandler<SpendCounterStep> = {
  run: (draft, step, env) => {
    const amount = wholeAmount(draft as GameState, step.amount, env, "spendCounter");
    // 745.2, 702.2.b.2: only from objects the spending player controls.
    const mine = boardObjects(draft as GameState, step.target, env).filter(
      (id) => draft.cards[id]!.controller === env.frame.controller,
    );
    const available = mine.reduce(
      (sum, id) => sum + countersOn(draft.cards[id]! as CardInstance, step.counter),
      0,
    );
    if (amount === 0 || available < amount) return { did: false, value: [] };
    const changed: CardInstanceId[] = [];
    let left = amount;
    for (const id of mine) {
      if (left === 0) break;
      const taken = takeCounters(draft, id, step.counter, left, true, env);
      if (taken > 0) changed.push(id);
      left -= taken;
    }
    return done(changed);
  },
};

const gainXpStep: StepHandler<GainXpStep> = {
  run: (draft, step, env) => {
    const amount = wholeAmount(draft as GameState, step.amount, env, "gainXp");
    gainXp(draft, seatOf(draft as GameState, env, step.player), amount, env);
    return { did: amount > 0, value: amount };
  },
};

const spendXpStep: StepHandler<SpendXpStep> = {
  run: (draft, step, env) => {
    const amount = wholeAmount(draft as GameState, step.amount, env, "spendXp");
    const seat = env.frame.controller;
    if (amount === 0 || !canSpendXp(draft as GameState, seat, amount)) {
      return { did: false, value: 0 };
    }
    spendXp(draft, seat, amount, env);
    return { did: true, value: amount };
  },
};

const channelStep: StepHandler<ChannelStep> = {
  run: (draft, step, env) => {
    const amount = wholeAmount(draft as GameState, step.amount, env, "channel");
    const seat = seatOf(draft as GameState, env, step.player);
    const executed = perform(
      draft,
      { kind: "channelRunes", seat, amount, exhausted: step.exhausted === true },
      { rules: env.ctx.rules, defs: env.ctx.defs },
    );
    const runes = executed
      .filter(({ event }) => event.kind === "channelRunes")
      .flatMap(({ cards }) => cards);
    if (runes.length > 0) {
      env.ctx.events.push({ kind: "runesChanneled", seat, runes });
      markCleanup(draft, "boardChange"); // 319.6
    }
    return done(runes);
  },
};

const giveMight: StepHandler<GiveMightStep> = {
  run: (draft, step, env) => {
    const duration = checkedDuration(step.duration);
    const amount =
      typeof step.amount === "number"
        ? step.amount
        : evaluateAmount(draft as GameState, step.amount, env.evalCtx);
    if (!Number.isInteger(amount)) throw new InternalEngineError("giveMight needs a whole number");
    const units = boardObjects(draft as GameState, step.target, env).filter((id) =>
      isUnit(draft as GameState, id, env),
    );
    if (amount === 0 || units.length === 0) return { did: false, value: [] };
    if (!canStart(draft as GameState, env, duration)) return { did: false, value: [] };
    const sourceId = sourceOf(env, "giveMight");
    if (!hasScriptReplacement(draft as GameState, env.ctx.defs, "wouldGiveMight")) {
      for (const target of units) {
        addEffect(
          draft,
          env.ctx.defs,
          {
            sourceId,
            target,
            op: {
              kind: "modifyMight",
              amount,
              ...(step.min === undefined ? {} : { min: step.min }),
              ...(step.max === undefined ? {} : { max: step.max }),
            },
            duration,
          },
          env.ctx.rules.effectProviders,
        );
        env.ctx.events.push({
          kind: "mightGiven",
          seat: env.frame.actor ?? env.frame.controller,
          source: sourceId,
          unit: target,
          amount,
          duration,
        });
      }
      return done(units);
    }
    const changed: CardInstanceId[] = [];
    for (const target of units) {
      const executed = perform(
        draft,
        {
          kind: "wouldGiveMight",
          unit: target,
          amount,
          duration,
          ...(step.min === undefined ? {} : { min: step.min }),
          ...(step.max === undefined ? {} : { max: step.max }),
          sourceId,
          controller: env.frame.controller,
          ...(env.frame.sourceType === undefined ? {} : { sourceType: env.frame.sourceType }),
          chooses: frameChooses(env.frame, target),
        },
        { rules: env.ctx.rules, defs: env.ctx.defs, events: env.ctx.events },
      );
      changed.push(
        ...executed
          .filter(({ event }) => event.kind === "wouldGiveMight")
          .flatMap(({ cards }) => cards),
      );
    }
    return done(changed);
  },
};

const buffBonus: StepHandler<BuffBonusStep> = {
  run: (draft, step, env) => {
    const duration = checkedDuration(step.duration);
    if (step.amount <= 0) return { did: false, value: [] };
    if (!canStart(draft as GameState, env, duration)) return { did: false, value: [] };
    const seat = env.frame.controller;
    addEffect(
      draft,
      env.ctx.defs,
      {
        sourceId: sourceOf(env, "buffBonus"),
        target: seat,
        op: { kind: "buffBonus", amount: step.amount },
        duration,
      },
      env.ctx.rules.effectProviders,
    );
    return { did: true, value: [] };
  },
};

const grantKeyword: StepHandler<GrantKeywordStep> = {
  run: (draft, step, env) => {
    const duration = checkedDuration(step.duration ?? "permanent");
    const targets = referencedObjects(draft as GameState, step.target, env).filter((id) => {
      const where = locateCard(draft as GameState, id);
      if (where === null) return false;
      // Hidden zones stay private: a granted keyword is only meaningful for
      // public cards (board, Chain, Trash, Banishment).
      return (
        where.zone !== "hand" &&
        where.zone !== "mainDeck" &&
        where.zone !== "runeDeck" &&
        where.zone !== "facedown"
      );
    });
    if (targets.length === 0) return { did: false, value: [] };
    if (!canStart(draft as GameState, env, duration)) return { did: false, value: [] };
    const sourceId = sourceOf(env, "grantKeyword");
    const rawValue = step.value;
    const value =
      rawValue !== undefined && typeof rawValue === "object" && isDynamicAmount(rawValue)
        ? evaluateAmount(draft as GameState, rawValue, env.evalCtx)
        : rawValue;
    if (typeof value === "number" && (!Number.isInteger(value) || value < 0)) {
      throw new InternalEngineError(`grantKeyword needs a non-negative whole number, not ${value}`);
    }
    const keyword: KeywordInstance =
      value === undefined
        ? { id: step.keyword }
        : { id: step.keyword, value: value as KeywordInstance["value"] };
    for (const target of targets) {
      addEffect(
        draft,
        env.ctx.defs,
        { sourceId, target, op: { kind: "grantKeyword", keyword }, duration },
        env.ctx.rules.effectProviders,
      );
    }
    return done(targets);
  },
};

const grantKeywordsFrom: StepHandler<GrantKeywordsFromStep> = {
  run: (draft, step, env) => {
    const state = draft as GameState;
    const duration = checkedDuration(step.duration ?? "permanent");
    const targets = boardObjects(state, step.target, env);
    const sources = referencedObjects(state, step.from, env).filter((id) => onBoard(state, id));
    if (targets.length === 0 || sources.length === 0) return { did: false, value: [] };
    if (!canStart(state, env, duration)) return { did: false, value: [] };
    const providers = env.ctx.rules.effectProviders;
    const keywords = keywordsOf(state, env.ctx.defs, sources[0]!, providers);
    if (keywords.length === 0) return { did: false, value: [] };
    const sourceId = sourceOf(env, "grantKeywordsFrom");
    for (const target of targets) {
      for (const keyword of keywords) {
        addEffect(
          draft,
          env.ctx.defs,
          { sourceId, target, op: { kind: "grantKeyword", keyword }, duration },
          providers,
        );
      }
    }
    return done(targets);
  },
};

const raiseMightTo: StepHandler<RaiseMightToStep> = {
  run: (draft, step, env) => {
    const state = draft as GameState;
    const duration = checkedDuration(step.duration);
    if (!canStart(state, env, duration)) return { did: false, value: [] };
    const providers = env.ctx.rules.effectProviders;
    const targets = boardObjects(state, step.target, env).filter((id) => isUnit(state, id, env));
    const references = boardObjects(state, step.to, env).filter((id) => isUnit(state, id, env));
    if (targets.length === 0 || references.length === 0) return { did: false, value: [] };
    const reference = references[0]!;
    const referenceMight = mightForReference(state, env.ctx.defs, reference, providers);
    const sourceId = sourceOf(env, "raiseMightTo");
    const changed: CardInstanceId[] = [];
    for (const target of targets) {
      if (target === reference) continue;
      const current = getMight(draft as GameState, env.ctx.defs, target, providers);
      const delta = referenceMight - current;
      if (delta <= 0) continue;
      addEffect(
        draft,
        env.ctx.defs,
        {
          sourceId,
          target,
          op: { kind: "modifyMight", amount: delta },
          duration,
        },
        providers,
      );
      changed.push(target);
    }
    return done(changed);
  },
};

const double: StepHandler<DoubleStep> = {
  run: (draft, step, env) => {
    const duration = checkedDuration(step.duration);
    const providers = env.ctx.rules.effectProviders;
    const units = boardObjects(draft as GameState, step.target, env).filter((id) =>
      isUnit(draft as GameState, id, env),
    );
    const changed: CardInstanceId[] = [];
    if (!canStart(draft as GameState, env, duration)) return { did: false, value: [] };
    for (const target of units) {
      if (step.attribute === "shield") {
        // "Double the [Shield]": adds a Shield instance equal to the current
        // Shield value, fixed now (like Might, 433.1.a).
        const shield = keywordValue(draft as GameState, env.ctx.defs, target, "shield", providers);
        if (shield === 0) continue;
        addEffect(
          draft,
          env.ctx.defs,
          {
            sourceId: sourceOf(env, "double"),
            target,
            op: { kind: "grantKeyword", keyword: { id: "shield", value: shield } },
            duration,
          },
          providers,
        );
        changed.push(target);
        continue;
      }
      // 433.1.a: by the current value, fixed now; a negative Might counts as 0 (143.2.c).
      const amount = mightForReference(draft as GameState, env.ctx.defs, target, providers);
      if (amount === 0) continue;
      addEffect(
        draft,
        env.ctx.defs,
        {
          sourceId: sourceOf(env, "double"),
          target,
          // The limit makes `addEffect` store the amount as a snapshot (479.4.b),
          // so later changes to the Might never change it (433.1.a).
          op: {
            kind: "modifyMight",
            amount,
            max: getMight(draft as GameState, env.ctx.defs, target, providers) + amount,
          },
          duration,
        },
        providers,
      );
      changed.push(target);
    }
    return done(changed);
  },
};

const swapMight: StepHandler<SwapMightStep> = {
  run: (draft, step, env) => {
    const state = draft as GameState;
    const duration = checkedDuration(step.duration);
    const units = boardObjects(state, step.target, env).filter((id) => isUnit(state, id, env));
    if (units.length !== 2 || units[0] === units[1]) return { did: false, value: [] };
    if (!canStart(state, env, duration)) return { did: false, value: [] };
    const providers = env.ctx.rules.effectProviders;
    const [first, second] = units as [CardInstanceId, CardInstanceId];
    const firstMight = mightForReference(state, env.ctx.defs, first, providers);
    const secondMight = mightForReference(state, env.ctx.defs, second, providers);
    const swaps: readonly (readonly [CardInstanceId, number])[] = [
      [first, secondMight],
      [second, firstMight],
    ];
    const sourceId = sourceOf(env, "swapMight");
    const changed: CardInstanceId[] = [];
    for (const [target, value] of swaps) {
      const current = getMight(draft as GameState, env.ctx.defs, target, providers);
      const delta = value - current;
      if (delta === 0) continue;
      addEffect(
        draft,
        env.ctx.defs,
        {
          sourceId,
          target,
          // The limit stores the delta as a snapshot (479.4.b), so later changes
          // to the Might add on top of the swapped value.
          op: { kind: "modifyMight", amount: delta, min: value, max: value },
          duration,
        },
        providers,
      );
      changed.push(target);
    }
    return done(changed);
  },
};

const restrictPlayer: StepHandler<RestrictPlayerStep> = {
  run: (draft, step, env) => {
    const state = draft as GameState;
    const duration = checkedDuration(step.duration ?? "thisTurn");
    if (duration === "thisTurn" && thisTurnEnded(state)) return { did: false, value: [] };
    const seat = seatOf(state, env, step.player ?? "opponent");
    addEffect(
      draft,
      env.ctx.defs,
      {
        sourceId: sourceOf(env, "restrictPlayer"),
        target: seat,
        op: { kind: "restriction", action: step.action },
        duration,
        controller: env.frame.controller,
      },
      env.ctx.rules.effectProviders,
    );
    return { did: true, value: seat };
  },
};

/** The handlers of this file, by step kind, for `STEP_HANDLERS`. */
export const STATUS_STEP_HANDLERS: Readonly<Record<string, StepHandler>> = Object.freeze({
  kill: {
    run: (draft, step: TargetStep & { readonly kind: string }, env) => {
      const targets = boardObjects(draft as GameState, step.target, env).filter((id) =>
        onBoard(draft as GameState, id),
      );
      const executed = killUnits(
        draft,
        targets,
        {
          ...env.ctx,
          cause: "instruction",
          attributedTo: env.frame.source,
          attributedBy: env.frame.controller,
          ...(env.frame.sourceType === undefined
            ? {}
            : { attributedSourceType: env.frame.sourceType }),
        },
        env.ctx.events,
      );
      // 359.3.e.14.b, 370.1.a.1: a kill replaced by another one (Guardian Angel
      // kills itself instead) did not kill the target, so the instruction is not did.
      return done(
        executed
          .filter(
            ({ event, cards }) =>
              event.kind === "kill" && targets.includes(event.unit) && cards.length > 0,
          )
          .flatMap(({ cards }) => cards),
      );
    },
  } as StepHandler,
  heal: {
    run: (draft, step: TargetStep & { readonly kind: string }, env) =>
      done(
        healUnits(
          draft,
          boardObjects(draft as GameState, step.target, env).filter(
            (id) => onBoard(draft as GameState, id) && isUnit(draft as GameState, id, env),
          ),
          env.ctx.events,
          { defs: env.ctx.defs, rules: env.ctx.rules },
        ),
      ),
  } as StepHandler,
  recall: {
    run: (draft, step: TargetStep & { readonly kind: string }, env) =>
      done(
        boardObjects(draft as GameState, step.target, env)
          .flatMap((card) => perform(draft, { kind: "recall", card }, env.ctx))
          .filter(({ event }) => event.kind === "recall")
          .flatMap(({ cards }) => cards),
      ),
  } as StepHandler,
  exhaust: exhaustOrReady(true) as StepHandler,
  ready: exhaustOrReady(false) as StepHandler,
  stun: stun as StepHandler,
  empower: changeEmpowered as StepHandler,
  disempower: changeEmpowered as StepHandler,
  buff: buff as StepHandler,
  addCounter: addCounter as StepHandler,
  removeCounter: removeCounter as StepHandler,
  spendCounter: spendCounter as StepHandler,
  gainXp: gainXpStep as StepHandler,
  spendXp: spendXpStep as StepHandler,
  channel: channelStep as StepHandler,
  giveMight: giveMight as StepHandler,
  buffBonus: buffBonus as StepHandler,
  grantKeyword: grantKeyword as StepHandler,
  grantKeywordsFrom: grantKeywordsFrom as StepHandler,
  raiseMightTo: raiseMightTo as StepHandler,
  double: double as StepHandler,
  swapMight: swapMight as StepHandler,
  restrictPlayer: restrictPlayer as StepHandler,
});
