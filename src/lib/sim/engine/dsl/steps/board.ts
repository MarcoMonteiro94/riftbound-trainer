/**
 * The bridge between the DSL and the F2 board primitives (#68): the steps that
 * Deal damage, Prevent it, Move units, take control and gain points. They only
 * call what F2 already does; no combat, damage or scoring rule lives here.
 *
 * - `deal` (418): `dealDamage` on units. One of two forms: `target` and
 *   `amount` ("Deal 3 to a unit"), or `split`, the name of a `split` step that
 *   already divided its amount among the targets (355.14: "Deal 3 split among
 *   up to 3 units"). Bonus Damage (712–715) is added to each hit that deals
 *   damage (715.2, 715.4) before `dealDamage` sees it, so that Prevent and the
 *   other replacements include it (715.4.a, 438.1.a.1): the `bonus` of the step
 *   plus the `bonusDamage` effects of the controller (summed once, 714).
 *   `bindLethal` is the result "If this kills it" reads (#148): a lethal Deal
 *   only kills in the next Cleanup (323.4), so the step records right after
 *   marking which units its damage made lethal, with the damage that did it
 *   (#1422); the `dealtLethal` condition is decided in the Cleanup after the
 *   player's replacement choice.
 * - `prevent` (438): a Delayed Replacement of `dealDamage` on units
 *   (`PREVENT_KIND`, `replacement.ts`); it is not a card effect that stays: it
 *   ends when its Prevent Value is used up or its window closes.
 * - `move` (421, 447–455): `moveUnits` with cause `effect`; the Attached cards
 *   go with the unit (718.5.c).
 * - `gainControl` (191): `changeController` to the effect's controller, or to the
 *   `player` it names ("Choose a player. They gain control of this"); with a
 *   `duration` ("until end of turn", "this combat") it also stores a `control`
 *   effect that gives the card back when it ends.
 * - `gainPoint` (194): the performed `gainPoints` of an effect, replaceable.
 *
 * `kill`, `heal` and `recall` are in `status.ts`. Like the other actions, these
 * do what they can and skip the rest (359.3.e.6), report `did` when something
 * changed and bind the objects (or the amount) they acted on.
 */

import type { Draft } from "immer";
import { hasLethalDamage, markCleanup } from "../../cleanup";
import {
  bonusDamageOf,
  bonusDamageOnUnit,
  dealDamage,
  isOnBoard,
  type DamageHit,
} from "../../damage";
import { InternalEngineError } from "../../errors";
import { addEffect, sourceOnBoard, turnWindowEnd, thisTurnEnded } from "../../layers";
import { changeController, moveGears, moveUnits } from "../../movement";
import { locationOf } from "../../query";
import { moveKey } from "../destinations";
import { queueConquerEffects } from "../triggers";
import { perform, PREVENT_KIND, type ReplacementEffect } from "../../replacement";
import { hasRestriction } from "../../restrictions";
import {
  isUnitLike,
  type CardInstanceId,
  type DamageInfo,
  type GameState,
  type Location,
  type Seat,
} from "../../types";
import { locateCard, moveCard } from "../../zones";
import type { Amount, BoundRef, FixedAmount } from "../amount";
import type { PlayerExpr } from "../condition";
import type { DelayedDuration, EffectDuration } from "../duration";
import { evaluateAmount, matchesFilter, objectsMatching, seatOfPlayer } from "../evaluate";
import type { ObjectFilter } from "../filter";
import type { StepEnv, StepHandler, StepOutcome } from "../interpreter";
import { boardObjects, referencedObjects, type ObjectRef } from "./status";

/* ---------------------------------------------------------------- */
/*  The steps (AST)                                                 */
/* ---------------------------------------------------------------- */

/**
 * 418: deal damage to units. Two forms, checked by the schema: `target` and
 * `amount` ("Deal 3 to a unit"), or `split`, the name of a `split` step that
 * divided its amount among the targets (355.14: "Deal 3 split among up to 3
 * units"). The `bonus` is Bonus Damage this Deal has of its own (713), on top of
 * the controller's effects; a split Deal takes none. `bind` records the units
 * that were dealt damage (1 or more after replacements). `bindLethal` records
 * the units this Deal dealt lethal damage to ("If this kills it", #148).
 */
export interface DealStep {
  readonly kind: "deal";
  readonly target?: ObjectRef;
  readonly amount?: Amount;
  readonly split?: BoundRef;
  /** The object that deals the damage ("they deal damage equal to their Mights"), when not the source. */
  readonly source?: ObjectRef;
  /** Bonus Damage this Deal has of its own (713): a number or a dynamic amount read now. */
  readonly bonus?: FixedAmount;
  readonly bind?: string;
  readonly bindLethal?: string;
}

/**
 * 438: "Prevent the next `amount` damage that would be dealt to `target` this
 * turn". `amount: "all"` is an infinite Prevent Value (438.1.b.1.b). Without a
 * `duration` it lasts this turn.
 */
export interface PreventStep {
  readonly kind: "prevent";
  /** The units to protect; absent when `all` is true (every unit). */
  readonly target?: ObjectRef;
  /** "Prevent all … damage this turn": one effect protecting every unit. */
  readonly all?: true;
  readonly amount: number | "all";
  /** Only damage whose source is a spell or an ability ("spell and ability damage"). */
  readonly sourceType?: "spell" | "ability" | "spellOrAbility";
  /** Only non-combat damage ("… damage this turn", never combat damage). */
  readonly excludeCombat?: true;
  readonly duration?: DelayedDuration;
  readonly bind?: string;
}

/**
 * Where a `move` takes its units: `"base"` is the Base of the controller of
 * the effect ("to your Base"); a bound object or a filter names the battlefield
 * (exactly one) to Move to. `"chosen"` asks the controller to choose a Base or
 * battlefield. `baseOf` is the Base of the controller of the referenced
 * object(s) ("its base"), `locationOf` the current Location of a referenced
 * object ("to its location"), `boundLocation` a Location a previous step bound
 * (`bindFrom`), and `eventLocation` the origin/destination of a `unitMoved`
 * trigger ("moved with it").
 */
export type MoveDestination =
  | "base"
  | "here"
  | "chosen"
  | BoundRef
  | ObjectFilter
  | { readonly baseOf: ObjectRef }
  | { readonly locationOf: ObjectRef }
  | { readonly boundLocation: string }
  | { readonly eventLocation: "from" | "to" };

/** 421: Move the units or gear `units` names to `to`, as an effect (not a Standard Move). */
export interface MoveStep {
  readonly kind: "move";
  readonly units: ObjectRef;
  readonly to: MoveDestination;
  /**
   * With `to: "chosen"`: only the battlefields matching this filter are
   * offered as destinations ("an occupied enemy battlefield if…").
   */
  readonly filter?: ObjectFilter;
  /** Who makes the Move ("they move …"): relative to the effect's controller; default acting seat. */
  readonly actor?: PlayerExpr;
  /** Bind the first moved unit's origin as a Location (for `boundLocation`). */
  readonly bindFrom?: string;
  /** The units that Moved (not the ones recalled instead, 449.2.c). */
  readonly bind?: string;
}

/** How long a `gainControl` lasts: the effect durations that end by themselves. */
export const CONTROL_DURATIONS = [
  "thisTurn",
  "thisCombat",
  "untilEndOfNextTurn",
  "untilYourNextTurn",
  "whileSourceOnBoard",
  "permanent",
] as const satisfies readonly EffectDuration[];

export type ControlDuration = (typeof CONTROL_DURATIONS)[number];

/**
 * 191: the controller of the effect takes control of the units and gear `target` names,
 * or the `player` it names ("Choose a player. They gain control of this"), for
 * good by default or for the `duration` ("gain control of it this turn").
 */
export interface GainControlStep {
  readonly kind: "gainControl";
  readonly target: ObjectRef;
  /** Who gains control: relative to the effect's controller by default. */
  readonly player?: PlayerExpr;
  readonly duration?: ControlDuration;
  readonly bind?: string;
}

/** 194: a player (you, by default) gains `amount` points (1 by default). */
export interface GainPointStep {
  readonly kind: "gainPoint";
  readonly amount?: number | BoundRef;
  readonly player?: PlayerExpr;
  readonly bind?: string;
}

/**
 * 383.4.g: activate the Conquer Effects of the units `units` names without a
 * Score ("activate the conquer effects of units here"). Each unit's controller
 * gets its own triggers.
 */
export interface ActivateConquerStep {
  readonly kind: "activateConquer";
  readonly units: ObjectRef;
  readonly bind?: string;
}

declare module "../step" {
  interface StepKinds {
    deal: DealStep;
    prevent: PreventStep;
    move: MoveStep;
    gainControl: GainControlStep;
    gainPoint: GainPointStep;
    activateConquer: ActivateConquerStep;
    becomeUnitGear: BecomeUnitGearStep;
  }
}

/* ---------------------------------------------------------------- */
/*  Helpers                                                         */
/* ---------------------------------------------------------------- */

const done = (changed: readonly CardInstanceId[]): StepOutcome => ({
  did: changed.length > 0,
  value: [...changed],
});

function isUnit(state: GameState, id: CardInstanceId, env: StepEnv): boolean {
  return isUnitLike(state, env.ctx.defs[state.cards[id]!.defId], id);
}

/** A whole, finite, non-negative amount; anything else in an action is an engine bug. */
function wholeAmount(state: GameState, amount: Amount, env: StepEnv, what: string): number {
  const value = evaluateAmount(state, amount, env.evalCtx);
  if (!Number.isInteger(value) || value < 0) {
    throw new InternalEngineError(`${what} needs a whole number, not ${value}`);
  }
  return value;
}

/** The units `ref` names that are on the board now. */
function boardUnits(state: GameState, ref: ObjectRef, env: StepEnv): CardInstanceId[] {
  return boardObjects(state, ref, env).filter((id) => isUnit(state, id, env));
}

function isGear(state: GameState, id: CardInstanceId, env: StepEnv): boolean {
  return env.ctx.defs[state.cards[id]!.defId]?.type === "gear";
}

/** The units and gear `ref` names that are on the board now (Base or battlefield). */
function boardMovables(state: GameState, ref: ObjectRef, env: StepEnv): CardInstanceId[] {
  return boardObjects(state, ref, env).filter((id) => {
    const where = locateCard(state, id);
    if (isUnit(state, id, env)) {
      return where?.zone === "base" || (where?.zone === "battlefield" && where.slot === "units");
    }
    if (isGear(state, id, env)) {
      return where?.zone === "base" || (where?.zone === "battlefield" && where.slot === "gear");
    }
    return false;
  });
}

/* ---------------------------------------------------------------- */
/*  deal (418, 712–715)                                             */
/* ---------------------------------------------------------------- */

/** A Deal that dealt nothing: no units, and an empty `bindLethal` for the condition to read. */
function noDeal(bindLethal: string | undefined): StepOutcome {
  return {
    did: false,
    value: [],
    ...(bindLethal === undefined
      ? {}
      : { binds: { [bindLethal]: [] }, lethal: { [bindLethal]: [] } }),
  };
}

function copyDamage(info: DamageInfo): DamageInfo {
  return { ...info, ...(info.sources === undefined ? {} : { sources: [...info.sources] }) };
}

/**
 * Deal `hits` as one action (418.1.b). A hit of less than 1 deals nothing and
 * gets no Bonus Damage (715.4); every other one gets the same Bonus Damage
 * (715.2). Returns the units that were dealt damage and, in `binds`, the ones
 * whose damage became lethal because of this Deal (`bindLethal`).
 */
function dealHits(
  draft: Draft<GameState>,
  hits: readonly DamageHit[],
  ownBonus: number | null,
  bindLethal: string | undefined,
  env: StepEnv,
  sourceOverride?: CardInstanceId | null,
): StepOutcome {
  const damageSource = sourceOverride === undefined ? env.frame.source : sourceOverride;
  // `null`: a split Deal, whose amount the `split` step already raised by the Bonus Damage (715.3).
  const split = ownBonus === null;
  const playerBonus = split
    ? 0
    : ownBonus +
      bonusDamageOf(
        draft as GameState,
        env.ctx.defs,
        env.frame.controller,
        env.ctx.rules.effectProviders,
      );
  // 712–715: the Bonus Damage the target itself grants (Void Gate), summed with the player's
  // (714) and applied to each target on its own (715.2). A negative total gives none (714.2).
  // A split Deal takes none: its targets were chosen before the amount was known (715.3).
  const real = hits
    .filter((hit) => hit.amount >= 1 && isOnBoard(draft as GameState, hit.unit))
    .map((hit) => ({
      ...hit,
      amount:
        hit.amount +
        (split
          ? 0
          : Math.max(
              0,
              playerBonus +
                bonusDamageOnUnit(
                  draft as GameState,
                  env.ctx.defs,
                  hit.unit,
                  env.ctx.rules.effectProviders,
                ),
            )),
    }));
  if (real.length === 0) return noDeal(bindLethal);
  // 142.4.b: what was already lethal before this Deal did not die because of it.
  const already = new Set(
    real.filter((hit) => hasLethalDamage(draft as GameState, env.ctx, hit.unit)).map((h) => h.unit),
  );
  const marked = dealDamage(
    draft,
    real,
    {
      source: damageSource,
      responsible: env.frame.controller,
      ...(env.frame.sourceType === undefined ? {} : { sourceType: env.frame.sourceType }),
      rules: env.ctx.rules,
      defs: env.ctx.defs,
    },
    env.ctx.events,
  );
  if (marked.length > 0 && damageSource !== null) {
    const counts = draft.turnCounters.damageDealtBySource as Record<string, number>;
    counts[damageSource] = (counts[damageSource] ?? 0) + 1;
  }
  // A lethal Deal kills in the next Cleanup (323.4, 142.4.b), not here.
  markCleanup(draft, "effectsChanged");
  const hit = marked.map((m) => m.unit);
  if (bindLethal === undefined) return done(hit);
  // 142.4.b: what was already lethal before this Deal did not die because of it.
  // The hits keep the damage that made them lethal (#1422): "If this kills it"
  // waits for the Cleanup to know whether that unit dies or a replacement saves
  // it (388.2, 388.3, 370.1.a.1, 429.5.c).
  const candidates = hit.filter(
    (unit) => !already.has(unit) && hasLethalDamage(draft as GameState, env.ctx, unit),
  );
  const lethalHits = candidates.map((unit) => {
    const info = draft.cards[unit]!.lastDamage;
    if (info === null) throw new InternalEngineError(`A lethal Deal left no damage on ${unit}`);
    return { unit, damage: copyDamage(info) };
  });
  return {
    ...done(hit),
    binds: { [bindLethal]: candidates },
    lethal: { [bindLethal]: lethalHits },
  };
}

const deal: StepHandler<DealStep> = {
  run: (draft, step, env) => {
    const state = draft as GameState;
    const sourceOverride =
      step.source === undefined ? undefined : (boardObjects(state, step.source, env)[0] ?? null);
    if (step.split !== undefined) {
      const division = env.frame.splits?.[step.split.bound];
      // Nothing was divided: the Deal does nothing and its results are empty (359.3.e.11).
      if (division === undefined) return noDeal(step.bindLethal);
      // The order the split step chose them in (its targets), not the object key order.
      const chosen = env.frame.bindings[step.split.bound];
      const order = typeof chosen === "object" ? chosen : [];
      const hits = order
        .filter((id) => Object.hasOwn(division, id) && Object.hasOwn(state.cards, id))
        .filter((id) => isUnit(state, id, env))
        .map((unit) => ({ unit, amount: division[unit]! }));
      return dealHits(draft, hits, null, step.bindLethal, env, sourceOverride);
    }
    if (step.target === undefined || step.amount === undefined) {
      throw new InternalEngineError("A deal needs a target and an amount, or a split");
    }
    const amount = wholeAmount(state, step.amount, env, "deal");
    const hits = boardUnits(state, step.target, env).map((unit) => ({ unit, amount }));
    const bonus = step.bonus === undefined ? 0 : wholeAmount(state, step.bonus, env, "deal bonus");
    return dealHits(draft, hits, bonus, step.bindLethal, env, sourceOverride);
  },
};

/** "It becomes a unit gear with Might equal to its Energy cost until you choose another" (Orianna). */
export interface BecomeUnitGearStep {
  readonly kind: "becomeUnitGear";
  readonly target: ObjectRef;
  readonly bind?: string;
  readonly duration?: EffectDuration;
  /** Fixed Might ("3 Might gear units", Upgrade!!!); absent: the gear's Energy cost. */
  readonly might?: number;
}

declare module "../step" {
  interface StepKinds {
    becomeUnitGear: BecomeUnitGearStep;
  }
}

const becomeUnitGear: StepHandler<BecomeUnitGearStep> = {
  run: (draft, step, env) => {
    const state = draft as GameState;
    const source = env.frame.source;
    if (source === null) return { did: false, value: [] };
    const previous = draft.effects.filter(
      (effect) => effect.sourceId === source && effect.op.kind === "unitGear",
    );
    for (const effect of previous) {
      if (typeof effect.target !== "string") continue;
      const old = effect.target as CardInstanceId;
      const where = locateCard(draft as GameState, old);
      if (where?.zone === "battlefield" && where.slot === "units") {
        moveCard(draft, old, {
          zone: "battlefield",
          battlefield: where.battlefield,
          slot: "gear",
        });
      }
    }
    draft.effects = draft.effects.filter(
      (effect) => !(effect.sourceId === source && effect.op.kind === "unitGear"),
    );
    const targets = boardObjects(state, step.target, env).filter((id) =>
      Boolean(env.ctx.defs[state.cards[id]!.defId]?.type === "gear"),
    );
    for (const id of targets) {
      const where = locateCard(draft as GameState, id);
      if (where?.zone === "battlefield" && where.slot === "gear") {
        moveCard(draft, id, {
          zone: "battlefield",
          battlefield: where.battlefield,
          slot: "units",
        });
      }
      const def = env.ctx.defs[state.cards[id]!.defId];
      addEffect(
        draft,
        env.ctx.defs,
        {
          sourceId: source,
          target: id,
          op: { kind: "unitGear", might: step.might ?? def?.energyCost ?? 0 },
          duration: step.duration ?? "whileSourceOnBoard",
        },
        env.ctx.rules.effectProviders,
      );
    }
    if (previous.length > 0 || targets.length > 0) markCleanup(draft, "effectsChanged");
    return done(targets);
  },
};

/* ---------------------------------------------------------------- */
/*  prevent (438)                                                   */
/* ---------------------------------------------------------------- */

const prevent: StepHandler<PreventStep> = {
  run: (draft, step, env) => {
    const state = draft as GameState;
    const duration = step.duration ?? "thisTurn";
    // 359.3.e.16: a window that ended before it was generated.
    if (duration === "thisTurn" && thisTurnEnded(state)) return { did: false, value: [] };
    const controller = env.frame.controller;
    const endsAfterTurn = turnWindowEnd(state, duration, controller);
    const addPrevent = (target: CardInstanceId | undefined): void => {
      const effect: ReplacementEffect = {
        id: `pv${draft.nextInstance}`,
        kind: PREVENT_KIND,
        timestamp: draft.nextTimestamp,
        sourceId: env.frame.source,
        controller,
        prevent: {
          ...(target === undefined ? {} : { target }),
          remaining: step.amount,
          duration,
          ...(step.sourceType === undefined ? {} : { sourceType: step.sourceType }),
          ...(step.excludeCombat === true ? { excludeCombat: true } : {}),
          ...(endsAfterTurn === undefined ? {} : { endsAfterTurn }),
        },
      };
      draft.nextInstance += 1;
      draft.nextTimestamp += 1;
      draft.replacements.push(JSON.parse(JSON.stringify(effect)));
    };
    if (step.all === true) {
      addPrevent(undefined);
      return { did: true, value: [] };
    }
    if (step.target === undefined) {
      throw new InternalEngineError("A prevent names a target or all units");
    }
    const units = boardUnits(state, step.target, env);
    for (const unit of units) addPrevent(unit);
    return done(units);
  },
};

/* ---------------------------------------------------------------- */
/*  move (421, 447–455)                                             */
/* ---------------------------------------------------------------- */

/** The one Location `to` names, or null when it does not name exactly one. */
function destinationOf(
  state: GameState,
  to: MoveDestination,
  env: StepEnv,
  actor: Seat,
): Location | null {
  if (to === "base") return { kind: "base", seat: actor };
  if (to === "here") {
    if (env.frame.source === null) return null;
    const where = locateCard(state, env.frame.source);
    if (where?.zone === "base") return { kind: "base", seat: where.seat };
    if (where?.zone === "battlefield" || where?.zone === "battlefieldCard") {
      const bf = state.battlefields[where.battlefield];
      return bf ? { kind: "battlefield", id: bf.card } : null;
    }
    return null;
  }
  if (to === "chosen") return null;
  if (typeof to === "object" && "baseOf" in to) {
    const first = boardObjects(state, to.baseOf, env)[0];
    if (first === undefined) return null;
    return { kind: "base", seat: state.cards[first]!.controller };
  }
  if (typeof to === "object" && "locationOf" in to) {
    const first = boardObjects(state, to.locationOf, env)[0];
    return first === undefined ? null : locationOf(state, first);
  }
  if (typeof to === "object" && "boundLocation" in to) {
    return env.frame.locations?.[to.boundLocation] ?? null;
  }
  if (typeof to === "object" && "eventLocation" in to) {
    return (to.eventLocation === "from" ? env.frame.eventFrom : env.frame.eventTo) ?? null;
  }
  if ("bound" in to) {
    const value = env.evalCtx.bindings[to.bound];
    if (value === undefined) throw new InternalEngineError(`"${to.bound}" is not bound`);
    const candidates = typeof value === "number" || typeof value === "string" ? [] : value;
    const battlefields = candidates.filter(
      (id) => Object.hasOwn(state.cards, id) && locateCard(state, id)?.zone === "battlefieldCard",
    );
    return battlefields.length === 1 ? { kind: "battlefield", id: battlefields[0]! } : null;
  }
  const candidates = objectsMatching(state, { ...to, type: "battlefield" }, env.evalCtx);
  const battlefields = candidates.filter(
    (id) => Object.hasOwn(state.cards, id) && locateCard(state, id)?.zone === "battlefieldCard",
  );
  return battlefields.length === 1 ? { kind: "battlefield", id: battlefields[0]! } : null;
}

function sameLocation(a: Location, b: Location): boolean {
  return a.kind === "base"
    ? b.kind === "base" && a.seat === b.seat
    : b.kind === "battlefield" && a.id === b.id;
}

/**
 * The locations `chosen` offers the controller: their Base and every
 * battlefield, or with `step.filter` only the battlefields matching it.
 */
export function chosenLocations(state: GameState, step: MoveStep, env: StepEnv, actor: Seat) {
  const units = boardMovables(state, step.units, env);
  if (units.length === 0) return null;
  const baseSeat = state.cards[units[0]!]!.controller ?? actor;
  const filter = step.filter;
  const battlefieldMatches = (id: CardInstanceId): boolean =>
    filter === undefined ||
    matchesFilter(state, id, { ...filter, type: "battlefield" }, env.evalCtx);
  const candidates = [
    ...(filter === undefined
      ? [{ token: "base", walk: { kind: "base", seat: baseSeat } as Location }]
      : []),
    ...state.battlefields
      .map((bf) => ({
        token: String(bf.card),
        walk: { kind: "battlefield", id: bf.card } as Location,
      }))
      .filter(({ walk }) => walk.kind === "battlefield" && battlefieldMatches(walk.id)),
  ].filter(({ walk }) => {
    // Do not offer a location every object is already at (a Move goes elsewhere, 447).
    return !units.every((id) => {
      const from = locationOf(state, id);
      return from !== null && sameLocation(from, walk);
    });
  });
  return { units, options: candidates.map(({ token }) => token), locations: candidates };
}

function moveUnitsTo(
  draft: Draft<GameState>,
  step: MoveStep,
  destination: Location | null,
  env: StepEnv,
  actor: Seat,
): StepOutcome {
  const state = draft as GameState;
  const candidates = boardMovables(state, step.units, env);
  const boundFrom =
    step.bindFrom !== undefined && candidates[0] !== undefined
      ? locationOf(state, candidates[0])
      : null;
  const locations =
    step.bindFrom !== undefined && boundFrom !== null
      ? { locations: { [step.bindFrom]: boundFrom } }
      : {};
  if (destination === null) return { did: false, value: [], ...locations };
  const providers = env.ctx.rules.effectProviders;
  const movables = candidates.filter((id) => {
    const from = locationOf(state, id);
    const restrictionContext = {
      ...(env.frame.sourceType === undefined ? {} : { sourceType: env.frame.sourceType }),
      sourceSeat: actor,
    };
    if (
      hasRestriction(state, env.ctx.defs, id, "move", providers, restrictionContext) ||
      (destination.kind === "base" &&
        hasRestriction(state, env.ctx.defs, id, "moveToBase", providers, restrictionContext))
    ) {
      return false;
    }
    if (from === null || sameLocation(from, destination)) return false;
    if (destination.kind === "base" && state.cards[id]!.controller !== destination.seat) {
      // A unit would be recalled (449.2.c); a gear cannot enter another player's Base.
      return isUnit(state, id, env);
    }
    return true;
  });
  if (movables.length === 0) return { did: false, value: [], ...locations };
  const units = movables.filter((id) => isUnit(state, id, env));
  const gears = movables.filter((id) => isGear(state, id, env));
  const moved: CardInstanceId[] = [];
  if (units.length > 0) {
    const result = moveUnits(
      draft,
      units,
      destination,
      { cause: "effect", by: actor, rules: env.ctx.rules, defs: env.ctx.defs },
      env.ctx.events,
    );
    moved.push(...result.moved);
  }
  // A gear attached to a unit that just moved went with it; it is already there.
  const remainingGears = gears.filter((id) => {
    const from = locationOf(draft as GameState, id);
    return from !== null && !sameLocation(from, destination);
  });
  if (remainingGears.length > 0) {
    const result = moveGears(
      draft,
      remainingGears,
      destination,
      { cause: "effect", by: actor, defs: env.ctx.defs },
      env.ctx.events,
    );
    moved.push(...result.moved);
  }
  return { ...done(moved), ...locations };
}

/** The seat making the Move: the step's actor, or the effect's acting seat. */
export function moveActor(state: GameState, step: MoveStep, env: StepEnv): Seat {
  return step.actor === undefined
    ? env.frame.controller
    : seatOfPlayer(state, env.evalCtx, step.actor, env.ctx.events);
}

/** The Location a `chosen` token names: `"base"` is that of the moving unit's controller. */
function tokenLocation(
  state: GameState,
  step: MoveStep,
  env: StepEnv,
  actor: Seat,
  token: string,
): Location | null {
  if (token === "base") {
    const first = boardMovables(state, step.units, env)[0];
    return { kind: "base", seat: first ? state.cards[first]!.controller : actor };
  }
  const battlefield = state.battlefields.find((bf) => bf.card === token);
  return battlefield ? { kind: "battlefield", id: battlefield.card } : null;
}

/**
 * The destination chosen as the effect was played, or null when the Move can no
 * longer go there: a battlefield that stopped matching the card's own
 * description is no longer a valid destination (355.4.a), so the instruction is
 * not followed and the rest of the effect goes on (359.3.e.6). A unit that is
 * already there, or left the board, is skipped by `moveUnitsTo`.
 */
function playedDestination(
  state: GameState,
  step: MoveStep,
  env: StepEnv,
  actor: Seat,
  token: string,
): Location | null {
  if (token === "") return null;
  if (
    token !== "base" &&
    step.filter !== undefined &&
    !matchesFilter(
      state,
      token as CardInstanceId,
      { ...step.filter, type: "battlefield" },
      env.evalCtx,
    )
  ) {
    return null;
  }
  return tokenLocation(state, step, env, actor, token);
}

const move: StepHandler<MoveStep> = {
  run: (draft, step, env) => {
    const state = draft as GameState;
    const actor = moveActor(state, step, env);
    if (step.to === "chosen") {
      // 355.4: chosen as it was played; asked here only when nobody could choose then.
      const played = env.frame.destinations?.[moveKey(step)];
      if (played !== undefined) {
        const destination = playedDestination(state, step, env, actor, played);
        return moveUnitsTo(draft, step, destination, env, actor);
      }
      const chosen = chosenLocations(state, step, env, actor);
      if (chosen === null || chosen.options.length === 0) return { did: false, value: [] };
      return {
        ask: { kind: "chooseLocation", options: chosen.options, move: true, units: chosen.units },
        seat: actor,
        memo: { stage: "destination" },
      };
    }
    return moveUnitsTo(draft, step, destinationOf(state, step.to, env, actor), env, actor);
  },
  resume: (draft, step, answer, env) => {
    if (typeof answer !== "string") {
      throw new InternalEngineError("chooseLocation answers a location token");
    }
    const state = draft as GameState;
    const actor = moveActor(state, step, env);
    const destination = tokenLocation(state, step, env, actor, answer);
    return moveUnitsTo(draft, step, destination, env, actor);
  },
};

/* ---------------------------------------------------------------- */
/*  gainControl (191)                                               */
/* ---------------------------------------------------------------- */

const gainControl: StepHandler<GainControlStep> = {
  run: (draft, step, env) => {
    const state = draft as GameState;
    const seat: Seat =
      step.player === undefined
        ? env.frame.controller
        : seatOfPlayer(state, env.evalCtx, step.player, env.ctx.events);
    const duration = step.duration ?? "permanent";
    // 359.3.e.16: "this turn" that ended before the effect was generated gives nothing.
    if (duration === "thisTurn" && thisTurnEnded(state)) return { did: false, value: [] };
    // "Until I leave the board": no control when the source is already gone.
    if (
      duration === "whileSourceOnBoard" &&
      (env.frame.source === null || !sourceOnBoard(state, env.frame.source))
    ) {
      return { did: false, value: [] };
    }
    const changed: CardInstanceId[] = [];
    for (const id of referencedObjects(state, step.target, env)) {
      // 191 + 355.9.a.2: a spell on the chain changes controller (and its
      // effect's "you" when it resolves); its owner still gets it after it
      // leaves the chain.
      const item = state.chain.items.find(
        (candidate) =>
          candidate.kind === "card" &&
          candidate.sourceId === id &&
          candidate.id !== state.chain.resolvingItem,
      );
      if (item !== undefined) {
        if (item.controller === seat) {
          changed.push(id);
          continue;
        }
        const from = item.controller;
        const draftItem = draft.chain.items.find((candidate) => candidate.id === item.id)!;
        draftItem.controller = seat;
        if (draftItem.frame !== undefined) draftItem.frame.controller = seat;
        draft.cards[id]!.controller = seat;
        env.ctx.events.push({ kind: "controllerChanged", card: id, from, to: seat });
        changed.push(id);
        continue;
      }
      const instance = state.cards[id];
      if (instance === undefined) continue;
      const type = env.ctx.defs[instance.defId]?.type;
      const where = locateCard(state, id);
      if (
        (type !== "unit" && type !== "gear") ||
        (where?.zone !== "base" && where?.zone !== "battlefield")
      ) {
        continue;
      }
      const from = instance.controller;
      if (!changeController(draft, id, seat, env.ctx.events)) continue;
      if (duration !== "permanent") {
        addEffect(
          draft,
          env.ctx.defs,
          {
            sourceId: env.frame.source ?? id,
            target: id,
            op: { kind: "control", seat, restoreTo: from },
            duration,
            controller: seat,
          },
          env.ctx.rules.effectProviders,
        );
      }
      changed.push(id);
    }
    return done(changed);
  },
};

/* ---------------------------------------------------------------- */
/*  gainPoint (194)                                                 */
/* ---------------------------------------------------------------- */

const gainPoint: StepHandler<GainPointStep> = {
  run: (draft, step, env) => {
    const amount = wholeAmount(draft as GameState, step.amount ?? 1, env, "gainPoint");
    if (amount === 0) return { did: false, value: 0 };
    const seat =
      step.player === undefined
        ? env.frame.controller
        : seatOfPlayer(draft as GameState, env.evalCtx, step.player, env.ctx.events);
    // 194.1: a performed event, so a replacement of gaining points can see it.
    const executed = perform(
      draft,
      { kind: "gainPoints", seat, amount, source: "effect" },
      { rules: env.ctx.rules, defs: env.ctx.defs, events: env.ctx.events },
    );
    return { did: executed.length > 0, value: amount };
  },
};

/* ---------------------------------------------------------------- */
/*  activateConquer (383.4.g)                                       */
/* ---------------------------------------------------------------- */

const activateConquer: StepHandler<ActivateConquerStep> = {
  run: (draft, step, env) => {
    const state = draft as GameState;
    const units = boardUnits(state, step.units, env).filter(
      (id) => locateCard(state, id)?.zone === "battlefield",
    );
    const count = queueConquerEffects(draft, units, env.ctx);
    return { did: count > 0, value: units };
  },
};

/** The handlers of this file, by step kind, for `STEP_HANDLERS`. */
export const BOARD_STEP_HANDLERS: Readonly<Record<string, StepHandler>> = Object.freeze({
  deal: deal as StepHandler,
  prevent: prevent as StepHandler,
  move: move as StepHandler,
  gainControl: gainControl as StepHandler,
  gainPoint: gainPoint as StepHandler,
  activateConquer: activateConquer as StepHandler,
  becomeUnitGear: becomeUnitGear as StepHandler,
});
