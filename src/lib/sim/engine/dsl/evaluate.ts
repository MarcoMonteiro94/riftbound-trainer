/**
 * Pure reads of the card-script AST: which objects match a filter, whether a
 * condition holds, how much an amount is worth. The executor, passives,
 * targets and triggers all ask through these, so a rule is read one way only.
 *
 * Everything is read now, from the state passed in (359.3.f.2: referents are
 * checked on execution). Might comes from `getMight` (layers, 143.2.c through
 * `mightForReference`); nothing here computes Might on its own.
 *
 * The objects are card instances. Without a `zone`, each type refers to its
 * usual zone (355.9.a): a unit, gear or rune on the board (355.9.a.1), a
 * spell Finalized on the chain (355.9.a.2), a legend in the Legend Zone
 * (355.9.a.4), a battlefield in the Battlefield Zone. Contested cannot be
 * read (190.3.d): no filter asks for it.
 */

import { costOfCard } from "../card-cost";
import { InternalEngineError } from "../errors";
import { hasKeyword } from "../keywords";
import { allEffects, mightForReference } from "../layers";
import { locationOf } from "../query";
import { HIDDEN_DEF_ID } from "../projection";
import type { EngineRules } from "../chain";
import {
  opponentOf,
  cardInstanceId,
  type ChainItem,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstance,
  type CardInstanceId,
  type CardType,
  type CombatResult,
  type GameEvent,
  type GameState,
  type Location,
  type PlayOrigin,
  type Seat,
} from "../types";
import { locateCard, playOriginOf, type CardLocation } from "../zones";
import type { Amount, BoundRef, NumberComparison } from "./amount";
import type { ChooserExpr, Condition, PlayerExpr, SeatOrder, Whose } from "./condition";
import type { ChosenByFilter, FilterZone, ObjectFilter } from "./filter";

/** What a step bound with `bind: name`: a set of objects, a number, a Seat or a chosen option. */
export type BoundValue = readonly CardInstanceId[] | number | string;

/** Who is asking, and what earlier steps bound. */
export interface EvalContext {
  readonly defs: CardDefinitionMap;
  /** For `effectProviders`: the passives' share of Might. */
  readonly rules: Pick<EngineRules, "effectProviders">;
  /** The object the ability or spell comes from (359.3.f.1); null when there is none. */
  readonly source: CardInstanceId | null;
  /** Whether the source effect is a spell or an ability, for source-typed untargetable. */
  readonly sourceType?: "spell" | "ability";
  /** The player "you", "friendly" and "enemy" are relative to (740.1, 359.3.f.4). */
  readonly controller: Seat;
  readonly bindings: Readonly<Record<string, BoundValue>>;
  /** The battlefield the triggering event names, read by `atEventBattlefield` (trigger conditions and effects). */
  readonly eventBattlefield?: CardInstanceId;
  /** The origin and destination of a triggering `unitMoved` event, read by `atEventLocation`. */
  readonly eventFrom?: Location;
  readonly eventTo?: Location;
  /** The player the triggering event is about ("they draw 1"), read by `eventPlayer`. */
  readonly eventPlayer?: Seat;
  /** The attacker of the Combat a `combatTie` event names, read by `attacker`. */
  readonly eventAttacker?: Seat;
  /** Where the triggering card was played from (`cardPlayed.origin`), read by `playOrigin`. */
  readonly eventOrigin?: PlayOrigin;
  /** The Combat Result of the triggering `combatEnded`, read by `combatResult`. */
  readonly eventCombatResult?: CombatResult;
  /** Excess Combat Damage of the triggering Combat, read by `excessDamageAssigned`. */
  readonly eventExcessDamage?: Readonly<Record<Seat, number>>;
  /** The Location kind an `enterBoard` event enters, read by `playedTo` in a replacement filter. */
  readonly playedTo?: "base" | "battlefield";
  /** The printed additional costs the play paid (`paidAdditional`, 356.2). */
  readonly paidAdditional?: readonly string[];
  /**
   * The source's Location when it triggered or left the board: `here` falls
   * back to it when the source is no longer on the board (Deathknell, 383.2.c.3).
   */
  readonly sourceLocation?: Location;
}

/** 708: Mighty is Might 5 or more. */
export const MIGHTY_THRESHOLD = 5;

/* ---------------------------------------------------------------- */
/*  Lookups                                                         */
/* ---------------------------------------------------------------- */

function instanceOf(state: GameState, id: CardInstanceId): CardInstance | undefined {
  return Object.hasOwn(state.cards, id) ? state.cards[id] : undefined;
}

function defOf(ctx: EvalContext, instance: CardInstance): CardDefinition {
  const def = Object.hasOwn(ctx.defs, instance.defId) ? ctx.defs[instance.defId] : undefined;
  if (!def) throw new InternalEngineError(`No definition ${instance.defId} for ${instance.id}`);
  return def;
}

function bound(ctx: EvalContext, ref: BoundRef): BoundValue {
  if (!Object.hasOwn(ctx.bindings, ref.bound)) {
    throw new InternalEngineError(`"${ref.bound}" is not bound`);
  }
  return ctx.bindings[ref.bound]!;
}

function boundObjects(ctx: EvalContext, ref: BoundRef): readonly CardInstanceId[] {
  const value = bound(ctx, ref);
  if (typeof value === "number" || typeof value === "string") {
    throw new InternalEngineError(`"${ref.bound}" is not a set of objects`);
  }
  return value;
}

export function compare(value: number, comparison: NumberComparison): boolean {
  switch (comparison.op) {
    case "eq":
      return value === comparison.value;
    case "lt":
      return value < comparison.value;
    case "lte":
      return value <= comparison.value;
    case "gt":
      return value > comparison.value;
    case "gte":
      return value >= comparison.value;
  }
}

function sameLocation(a: Location, b: Location): boolean {
  return a.kind === "base"
    ? b.kind === "base" && a.seat === b.seat
    : b.kind === "battlefield" && a.id === b.id;
}

/** A permanent at a Location: a Base or a battlefield (197–200). */
function onBoard(where: CardLocation | null): boolean {
  return where?.zone === "base" || where?.zone === "battlefield";
}

/** 355.9.a: the zone a type refers to when the filter names none. */
function inDefaultZone(
  state: GameState,
  id: CardInstanceId,
  type: CardType,
  where: CardLocation | null,
): boolean {
  switch (type) {
    case "unit":
    case "gear":
    case "rune":
      return onBoard(where);
    case "spell":
      return state.chain.items.some(
        (item) => item.kind === "card" && item.sourceId === id && item.status === "finalized",
      );
    case "legend":
      return where?.zone === "legendZone";
    case "battlefield":
      return where?.zone === "battlefieldCard";
  }
}

function inZone(where: CardLocation | null, zone: FilterZone): boolean {
  return zone === "board" ? onBoard(where) : where?.zone === zone;
}

/** The player who controls `id`: a battlefield's controller (190.2), else the card's. */
function controllerOfObject(
  state: GameState,
  instance: CardInstance,
  where: CardLocation | null,
): Seat | null {
  if (where?.zone === "battlefieldCard") return state.battlefields[where.battlefield]!.controller;
  return instance.controller;
}

/**
 * Where "here" is (359.3.f.1): the source's Location, or the battlefield when
 * the source is one. Null when the source is nowhere on the board.
 */
function hereOf(state: GameState, ctx: EvalContext): Location | null {
  if (ctx.source !== null && instanceOf(state, ctx.source)) {
    const where = locateCard(state, ctx.source);
    if (where?.zone === "battlefieldCard") {
      return { kind: "battlefield", id: state.battlefields[where.battlefield]!.card };
    }
    const here = locationOf(state, ctx.source);
    if (here !== null) return here;
  }
  return ctx.sourceLocation ?? null;
}

/**
 * 710–711: on the board, the Might abilities read (current, through the
 * layers, negative as 0, 143.2.c); anywhere else the printed Might.
 */
function mightOf(
  state: GameState,
  ctx: EvalContext,
  id: CardInstanceId,
  def: CardDefinition,
  where: CardLocation | null,
): number {
  if (onBoard(where)) return mightForReference(state, ctx.defs, id, ctx.rules.effectProviders);
  return def.might ?? 0;
}

/** 710–711: the Might `id` reads now (effective on the board, printed elsewhere), 0 when absent. */
export function mightOfObject(state: GameState, ctx: EvalContext, id: CardInstanceId): number {
  const instance = instanceOf(state, id);
  if (!instance) return 0;
  const def = defOf(ctx, instance);
  if (def.type !== "unit") return 0;
  return mightOf(state, ctx, id, def, locateCard(state, id));
}

/* ---------------------------------------------------------------- */
/*  Filters                                                         */
/* ---------------------------------------------------------------- */

/** How `matchesFilter` reads a filter. */
export interface MatchOptions {
  /**
   * Skip the usual zone of 355.9.a when the filter names none: the object is
   * already known (the object an event concerns, a card played or drawn) and
   * the filter only narrows what it is.
   */
  readonly anyZone?: boolean;
}

/**
 * An ability on the chain is an object a filter can name (`type: "ability"`,
 * 426.3: "Counter an ability"). Its id is its `ChainItemId`, read where
 * objects are `CardInstanceId`s (ids never collide: both come from
 * `nextInstance`, `c…` and `ch…`).
 */
function abilityItemOf(state: GameState, objectId: CardInstanceId): ChainItem | undefined {
  return state.chain.items.find(
    (item) => item.kind === "ability" && String(item.id) === String(objectId),
  );
}

/** The chain item of a card on the chain, if it is there. */
function cardItemOf(state: GameState, objectId: CardInstanceId): ChainItem | undefined {
  return state.chain.items.find((item) => item.kind === "card" && item.sourceId === objectId);
}

/** Every target a chain item has chosen, across its target bindings. */
function chosenTargetsOf(item: ChainItem): CardInstanceId[] {
  const targets = item.frame?.targets;
  if (targets === undefined) return [];
  return Object.values(targets).flat();
}

/** Whether the chain item chose at least one target matching `filter`. */
function hasChosenMatching(
  state: GameState,
  item: ChainItem,
  filter: ObjectFilter,
  ctx: EvalContext,
): boolean {
  return chosenTargetsOf(item).some((id) => matchesFilter(state, id, filter, ctx));
}

/** Whether a chain item's paid cost satisfies the `paidCost`/`paidPowerCost` filter. */
function paidCostMatches(item: ChainItem, filter: ObjectFilter): boolean {
  if (filter.paidCost === undefined && filter.paidPowerCost === undefined) return true;
  const paid = item.paidCost;
  if (paid === undefined) return false;
  if (filter.paidCost !== undefined && !compare(paid.energy, filter.paidCost)) return false;
  if (filter.paidPowerCost !== undefined && !compare(paid.power.length, filter.paidPowerCost)) {
    return false;
  }
  return true;
}

/**
 * Whether the ability item matches `filter`: only a filter that names the
 * type `ability` (directly or in every branch of `anyOf`) does, and only a
 * Finalized item (355.9.a.2, like a spell). Inside `not`, a part naming no
 * type reads the ability it narrows (`inherited`). An ability has no traits, cost,
 * exhaustion or Location, so a filter on any of them never matches it.
 */
function abilityMatches(
  state: GameState,
  item: ChainItem,
  filter: ObjectFilter,
  ctx: EvalContext,
  options: MatchOptions,
  inherited = false,
): boolean {
  if (item.status !== "finalized") return false;
  const id = cardInstanceId(item.id);
  const types =
    filter.type === undefined
      ? null
      : typeof filter.type === "string"
        ? [filter.type]
        : filter.type;
  if (types === null ? !inherited && filter.anyOf === undefined : !types.includes("ability")) {
    return false;
  }
  if (
    filter.zone !== undefined ||
    filter.location !== undefined ||
    filter.atEventBattlefield !== undefined ||
    filter.atEventLocation !== undefined ||
    filter.at !== undefined ||
    filter.atLocationOf !== undefined ||
    filter.tags !== undefined ||
    filter.keyword !== undefined ||
    filter.might !== undefined ||
    filter.mighty !== undefined ||
    filter.cost !== undefined ||
    filter.powerCost !== undefined ||
    filter.exhausted !== undefined ||
    filter.empowered !== undefined ||
    filter.damaged !== undefined ||
    filter.token === true ||
    filter.battlefieldStatus !== undefined ||
    filter.domain !== undefined ||
    filter.inCombat !== undefined ||
    filter.inCombatWith !== undefined ||
    filter.chosenBy !== undefined ||
    filter.inShowdown !== undefined ||
    filter.occupiedByUnits !== undefined ||
    filter.playedTo !== undefined ||
    filter.attached !== undefined ||
    filter.attacking !== undefined ||
    filter.role !== undefined ||
    filter.conqueredThisTurn !== undefined ||
    filter.playedFromHand !== undefined ||
    filter.playedFrom !== undefined ||
    filter.playOrigin !== undefined ||
    filter.name !== undefined ||
    filter.defId !== undefined ||
    filter.self === true ||
    filter.owner !== undefined ||
    filter.sameName === true
  ) {
    return false;
  }
  if (
    filter.controller !== undefined &&
    (item.controller === ctx.controller) !== (filter.controller === "friendly")
  ) {
    return false;
  }
  if (filter.in !== undefined && !boundObjects(ctx, filter.in).includes(id)) return false;
  if (filter.chosen !== undefined && !hasChosenMatching(state, item, filter.chosen, ctx)) {
    return false;
  }
  if (!paidCostMatches(item, filter)) return false;
  if (filter.not !== undefined && abilityMatches(state, item, filter.not, ctx, options, true)) {
    return false;
  }
  return (
    filter.anyOf === undefined ||
    filter.anyOf.some((part) => abilityMatches(state, item, part, ctx, options, inherited))
  );
}

/** The printed Energy or Power count of the object `ref` names; null when none exists. */
function boundCost(
  state: GameState,
  ctx: EvalContext,
  ref: BoundRef,
  attribute: "energy" | "power",
): number {
  const value = bound(ctx, ref);
  if (typeof value === "number" || typeof value === "string") {
    throw new InternalEngineError(`"${ref.bound}" is not a set of objects`);
  }
  for (const id of value) {
    if (!Object.hasOwn(state.cards, id)) continue;
    const cost = costOfCard(id, state, ctx.defs);
    return attribute === "energy" ? cost.energy : cost.power.length;
  }
  return -1;
}

/**
 * 355.7: whether `objectId` is a target of a spell or ability on the chain
 * matching `by` ("being chosen by an enemy Fury spell").
 */
function isChosenBy(
  state: GameState,
  objectId: CardInstanceId,
  by: ChosenByFilter,
  ctx: EvalContext,
): boolean {
  for (const item of state.chain.items) {
    const groups = Object.values(item.frame?.targets ?? {});
    if (!groups.some((targets) => targets.includes(objectId))) continue;
    const sourceType = item.kind === "card" ? "spell" : "ability";
    if (by.sourceType !== undefined && by.sourceType !== sourceType) continue;
    const chooser = item.frame?.actor ?? item.controller;
    if (
      by.controller !== undefined &&
      (chooser === ctx.controller) !== (by.controller === "friendly")
    ) {
      continue;
    }
    if (by.domain !== undefined) {
      const sourceId = item.sourceId;
      const source =
        sourceId === null || sourceId === undefined ? undefined : instanceOf(state, sourceId);
      const def = source === undefined ? undefined : defOf(ctx, source);
      if (def === undefined || !def.domains.includes(by.domain)) continue;
    }
    return true;
  }
  return false;
}

/** Whether `objectId` matches `filter` for `ctx` (355.9.a–b, 740). */
export function matchesFilter(
  state: GameState,
  objectId: CardInstanceId,
  filter: ObjectFilter,
  ctx: EvalContext,
  options: MatchOptions = {},
): boolean {
  const ability = abilityItemOf(state, objectId);
  if (ability !== undefined) return abilityMatches(state, ability, filter, ctx, options);
  const instance = instanceOf(state, objectId);
  if (!instance) return false;
  // A projected state's hidden card (`projectState`): nothing is known of it, so no filter matches.
  if (instance.defId === HIDDEN_DEF_ID) return false;
  const def = defOf(ctx, instance);
  const where = locateCard(state, objectId);

  const types =
    filter.type === undefined
      ? null
      : typeof filter.type === "string"
        ? [filter.type]
        : filter.type;
  if (types !== null && !types.includes(def.type)) return false;
  if (filter.name !== undefined && def.name !== filter.name) return false;
  if (filter.defId !== undefined && instance.defId !== filter.defId) return false;
  if (filter.zone !== undefined) {
    if (!inZone(where, filter.zone)) return false;
  } else if (!options.anyZone && filter.type === undefined && filter.anyOf !== undefined) {
    // The branches of `anyOf` name their own types/zones: each branch applies
    // the usual zone of 355.9.a (a facedown card can match a branch with an
    // explicit `zone: "facedown"` even though its type is `unit`).
  } else if (!options.anyZone && !inDefaultZone(state, objectId, def.type, where)) {
    return false;
  }

  if (filter.controller !== undefined) {
    const controller = controllerOfObject(state, instance, where);
    if (controller === null) return false;
    const friendly = controller === ctx.controller;
    if (friendly !== (filter.controller === "friendly")) return false;
  }

  if (filter.owner !== undefined) {
    const friendly = instance.owner === ctx.controller;
    if (friendly !== (filter.owner === "friendly")) return false;
  }

  if (filter.sameName === true) {
    if (ctx.source === null) return false;
    const source = instanceOf(state, ctx.source);
    if (source === undefined || source.defId === HIDDEN_DEF_ID) return false;
    const sourceDef = defOf(ctx, source);
    if (sourceDef.name !== def.name) return false;
  }

  if (filter.location !== undefined) {
    const at =
      where?.zone === "battlefieldCard" ? null : (locationOf(state, objectId) as Location | null);
    if (at === null) return false;
    if (filter.location === "here") {
      const here = hereOf(state, ctx);
      if (here === null || !sameLocation(at, here)) return false;
    } else if (filter.location === "hereBattlefield") {
      const here = hereOf(state, ctx);
      if (here?.kind !== "battlefield" || at.kind !== "battlefield" || at.id !== here.id) {
        return false;
      }
    } else if (at.kind !== filter.location) {
      return false;
    }
  }

  if (filter.atEventBattlefield !== undefined) {
    const at =
      where?.zone === "battlefieldCard" ? null : (locationOf(state, objectId) as Location | null);
    if (
      ctx.eventBattlefield === undefined ||
      at?.kind !== "battlefield" ||
      at.id !== ctx.eventBattlefield
    ) {
      return false;
    }
  }

  if (filter.atEventLocation !== undefined) {
    const at =
      where?.zone === "battlefieldCard" ? null : (locationOf(state, objectId) as Location | null);
    if (at === null) return false;
    const from = ctx.eventFrom;
    const to = ctx.eventTo;
    const matches =
      filter.atEventLocation === "from"
        ? from !== undefined && sameLocation(at, from)
        : filter.atEventLocation === "to"
          ? to !== undefined && sameLocation(at, to)
          : (from !== undefined && sameLocation(at, from)) ||
            (to !== undefined && sameLocation(at, to));
    if (!matches) return false;
  }

  if (filter.at !== undefined) {
    const at =
      where?.zone === "battlefieldCard" ? null : (locationOf(state, objectId) as Location | null);
    if (at?.kind !== "battlefield") return false;
    if (!boundObjects(ctx, filter.at).some((field) => String(field) === String(at.id))) {
      return false;
    }
  }

  if (filter.atLocationOf !== undefined) {
    const at =
      where?.zone === "battlefieldCard" ? null : (locationOf(state, objectId) as Location | null);
    if (at === null) return false;
    const matches = boundObjects(ctx, filter.atLocationOf).some((ref) => {
      if (!Object.hasOwn(state.cards, ref)) return false;
      const other = locationOf(state, ref);
      return other !== null && sameLocation(at, other);
    });
    if (!matches) return false;
  }

  if (filter.tags !== undefined && !filter.tags.every((tag) => def.tags.includes(tag))) {
    return false;
  }
  if (filter.domain !== undefined && !def.domains.includes(filter.domain)) return false;
  if (filter.inCombat !== undefined) {
    const inCombat = state.showdown?.combat?.designations[objectId] !== undefined;
    if (inCombat !== filter.inCombat) return false;
  }
  if (filter.inCombatWith !== undefined) {
    const combat = state.showdown?.combat ?? null;
    const role = combat?.designations[objectId];
    if (combat === null || role === undefined) return false;
    const bf = state.battlefields.find(
      (candidate) => candidate.card === state.showdown!.battlefield,
    );
    if (bf === undefined) return false;
    const partners = bf.units.filter(
      (id) =>
        id !== objectId &&
        combat.designations[id] !== undefined &&
        combat.designations[id] !== role,
    );
    if (!partners.some((id) => matchesFilter(state, id, filter.inCombatWith!, ctx))) return false;
  }
  if (filter.chosenBy !== undefined && !isChosenBy(state, objectId, filter.chosenBy, ctx)) {
    return false;
  }
  if (filter.inShowdown !== undefined) {
    const at =
      where?.zone === "battlefieldCard"
        ? { kind: "battlefield" as const, id: state.battlefields[where.battlefield]!.card }
        : locationOf(state, objectId);
    const inShowdown =
      state.showdown !== null && at?.kind === "battlefield" && at.id === state.showdown.battlefield;
    if (inShowdown !== filter.inShowdown) return false;
  }
  if (filter.occupiedByUnits !== undefined) {
    if (where?.zone !== "battlefieldCard") return false;
    const wanted =
      filter.occupiedByUnits === "friendly" ? ctx.controller : opponentOf(ctx.controller);
    const field = state.battlefields[where.battlefield]!;
    if (!field.units.some((id) => state.cards[id]?.controller === wanted)) return false;
  }
  if (filter.playedTo !== undefined && ctx.playedTo !== filter.playedTo) return false;
  if (filter.attacking !== undefined) {
    const attacking = state.showdown?.combat?.designations[objectId] === "attacker";
    if (attacking !== filter.attacking) return false;
  }
  if (filter.role !== undefined) {
    if (state.showdown?.combat?.designations[objectId] !== filter.role) return false;
  }
  if (filter.conqueredThisTurn !== undefined) {
    if (where?.zone !== "battlefieldCard") return false;
    const conquered = state.conqueredThisTurn[ctx.controller].includes(objectId);
    if (conquered !== filter.conqueredThisTurn) return false;
  }
  if (filter.playedFromHand !== undefined) {
    const origin = playOriginOf(state, objectId);
    if (origin === null) return false;
    if ((origin === "hand") !== filter.playedFromHand) return false;
  }
  if (filter.playedFrom !== undefined) {
    const origin = playOriginOf(state, objectId);
    if (origin === null || origin !== filter.playedFrom) return false;
  }
  if (filter.playOrigin !== undefined) {
    const origin = playOriginOf(state, objectId);
    if (origin === null || origin !== filter.playOrigin) return false;
  }
  // Printed, granted and removed keywords (801.3, layer 3).
  if (
    filter.keyword !== undefined &&
    !hasKeyword(state, ctx.defs, objectId, filter.keyword, ctx.rules.effectProviders)
  ) {
    return false;
  }

  if (filter.might !== undefined || filter.mighty !== undefined) {
    if (def.type !== "unit") return false;
    const might = mightOf(state, ctx, objectId, def, where);
    if (filter.might !== undefined && !compare(might, filter.might)) return false;
    if (filter.mighty !== undefined && might >= MIGHTY_THRESHOLD !== filter.mighty) return false;
  }
  if (
    filter.cost !== undefined ||
    filter.powerCost !== undefined ||
    filter.costAtMostBound !== undefined ||
    filter.powerCostAtMostBound !== undefined ||
    filter.costBelowPoints !== undefined
  ) {
    const cost = costOfCard(objectId, state, ctx.defs);
    if (filter.cost !== undefined && !compare(cost.energy, filter.cost)) return false;
    if (filter.powerCost !== undefined && !compare(cost.power.length, filter.powerCost)) {
      return false;
    }
    if (filter.costAtMostBound !== undefined) {
      const limit = boundCost(state, ctx, filter.costAtMostBound, "energy");
      if (cost.energy > limit) return false;
    }
    if (filter.powerCostAtMostBound !== undefined) {
      const limit = boundCost(state, ctx, filter.powerCostAtMostBound, "power");
      if (cost.power.length > limit) return false;
    }
    if (filter.costBelowPoints !== undefined) {
      const seat = filter.costBelowPoints === "you" ? ctx.controller : opponentOf(ctx.controller);
      if (!(cost.energy < state.players[seat].points)) return false;
    }
  }
  if (filter.chosen !== undefined) {
    const item = cardItemOf(state, objectId);
    if (item === undefined || !hasChosenMatching(state, item, filter.chosen, ctx)) return false;
  }
  if (filter.paidCost !== undefined || filter.paidPowerCost !== undefined) {
    const item = cardItemOf(state, objectId);
    if (item === undefined || !paidCostMatches(item, filter)) return false;
  }
  if (filter.exhausted !== undefined && instance.exhausted !== filter.exhausted) return false;
  if (filter.empowered !== undefined && (instance.empowered === true) !== filter.empowered) {
    return false;
  }
  if (filter.damaged !== undefined) {
    if (def.type !== "unit") return false;
    if (instance.damage > 0 !== filter.damaged) return false;
  }
  if (filter.token !== undefined && (instance.token === true) !== filter.token) return false;

  if (filter.battlefieldStatus !== undefined) {
    if (where?.zone !== "battlefieldCard") return false;
    const bf = state.battlefields[where.battlefield]!;
    const occupied = bf.units.length > 0;
    const uncontrolled = bf.controller === null;
    const status = {
      occupied,
      uncontrolled,
      open: !occupied && uncontrolled,
    }[filter.battlefieldStatus];
    if (!status) return false;
  }

  if (filter.attached !== undefined && (instance.attachedTo !== undefined) !== filter.attached) {
    return false;
  }
  if (filter.self !== undefined && (objectId === ctx.source) !== filter.self) return false;
  if (
    filter.chosenChampion !== undefined &&
    (instance.chosenChampion === true) !== filter.chosenChampion
  ) {
    return false;
  }
  if (filter.in !== undefined && !boundObjects(ctx, filter.in).includes(objectId)) return false;
  if (filter.not !== undefined && matchesFilter(state, objectId, filter.not, ctx, options)) {
    return false;
  }
  if (
    filter.anyOf !== undefined &&
    !filter.anyOf.some((alternative) => matchesFilter(state, objectId, alternative, ctx, options))
  ) {
    return false;
  }
  return true;
}

/**
 * 756–758: whether `ctx.controller`'s spells and abilities cannot choose
 * `objectId` (an `untargetable` effect on it, 757). Only target choices read
 * it: criteria still match the object (355.10.d).
 */
export function isUntargetable(
  state: GameState,
  objectId: CardInstanceId,
  ctx: EvalContext,
): boolean {
  const instance = instanceOf(state, objectId);
  if (!instance) return false;
  const controller = controllerOfObject(state, instance, locateCard(state, objectId));
  return allEffects(state, ctx.defs, ctx.rules.effectProviders).some(
    (effect) =>
      effect.target === objectId &&
      effect.op.kind === "untargetable" &&
      (effect.op.by === undefined || controller !== ctx.controller) &&
      (effect.op.sourceType === undefined ||
        ctx.sourceType === undefined ||
        effect.op.sourceType === ctx.sourceType),
  );
}

export interface MatchOptions {
  /**
   * The objects are candidates for a target choice (355.9): leave out the
   * untargetable ones (758). Off by default: a criterion ("all enemy units")
   * is not a choice (355.10.d).
   */
  readonly targeting?: boolean;
}

/** Every object matching `filter`, in the order of `state.cards`. */
export function objectsMatching(
  state: GameState,
  filter: ObjectFilter,
  ctx: EvalContext,
  options: MatchOptions = {},
): CardInstanceId[] {
  return [
    ...Object.keys(state.cards).map(cardInstanceId),
    ...state.chain.items
      .filter((item) => item.kind === "ability")
      .map((item) => cardInstanceId(item.id)),
  ].filter(
    (id) =>
      matchesFilter(state, id, filter, ctx) &&
      !(options.targeting === true && isUntargetable(state, id, ctx)),
  );
}

/* ---------------------------------------------------------------- */
/*  Conditions                                                      */
/* ---------------------------------------------------------------- */

function seatOf(ctx: EvalContext, whose: Whose): Seat {
  return whose === "you" ? ctx.controller : opponentOf(ctx.controller);
}

/**
 * The seat a step's player expression names: "you"/"opponent" relative to the
 * effect's controller, or the owner of a bound object. A bound object that
 * already left its zone (returned to hand, banned, killed…) is looked up in
 * `events`, which keep its owner.
 */
export function seatOfPlayer(
  state: GameState,
  ctx: EvalContext,
  ref: PlayerExpr,
  events?: readonly GameEvent[],
): Seat {
  if (ref === "eventPlayer") {
    if (ctx.eventPlayer === undefined) {
      throw new InternalEngineError("No event player for this effect");
    }
    return ctx.eventPlayer;
  }
  if (ref === "you" || ref === "opponent") return seatOf(ctx, ref);
  if ("boundPlayer" in ref) {
    const value = bound(ctx, ref.boundPlayer);
    if (value !== "p1" && value !== "p2") {
      throw new InternalEngineError(`"${ref.boundPlayer.bound}" is not bound to a player`);
    }
    return value;
  }
  if ("controllerOf" in ref) {
    const value = bound(ctx, ref.controllerOf);
    if (typeof value === "number" || typeof value === "string") {
      throw new InternalEngineError(`"${ref.controllerOf.bound}" is not a set of objects`);
    }
    for (const id of value) {
      const item = state.chain.items.find(
        (candidate) =>
          (candidate.kind === "card" && candidate.sourceId === id) ||
          (candidate.kind === "ability" && String(candidate.id) === String(id)),
      );
      if (item !== undefined) return item.controller;
      const instance = instanceOf(state, id);
      if (instance !== undefined) return instance.controller;
    }
    throw new InternalEngineError(
      `No bound object to read the controller of "${ref.controllerOf.bound}"`,
    );
  }
  const value = bound(ctx, ref.ownerOf);
  if (typeof value === "number" || typeof value === "string") {
    throw new InternalEngineError(`"${ref.ownerOf.bound}" is not a set of objects`);
  }
  for (const id of value) {
    const instance = instanceOf(state, id);
    if (instance) return instance.owner;
  }
  if (events !== undefined) {
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const event = events[i]!;
      const card =
        "card" in event && typeof event.card === "string"
          ? event.card
          : "unit" in event && typeof event.unit === "string"
            ? event.unit
            : null;
      if (card === null || !value.includes(card as CardInstanceId)) continue;
      if ("owner" in event && (event.owner === "p1" || event.owner === "p2")) return event.owner;
      if ("seat" in event && (event.seat === "p1" || event.seat === "p2")) return event.seat;
    }
  }
  throw new InternalEngineError(`No bound object to read the owner of "${ref.ownerOf.bound}"`);
}

/**
 * The seats that act or choose, in explicit order: the Turn Player first by
 * default (383.3.d–383.3.d.1), or the effect's actor / the actor's opponent
 * first when the card says so ("Starting with the next player").
 */
export function orderedSeats(
  state: GameState,
  actor: Seat,
  order: SeatOrder = "turnPlayer",
): Seat[] {
  const first =
    order === "actor" ? actor : order === "opponent" ? opponentOf(actor) : state.turn.turnPlayer;
  return [first, opponentOf(first)];
}

/** The seat (or, for `"each"`, the seats in order) a choice step asks. */
export function chooserSeats(
  state: GameState,
  ctx: EvalContext,
  chooser: ChooserExpr | undefined,
  order?: SeatOrder,
  events?: readonly GameEvent[],
): Seat[] {
  if (chooser === "each") return orderedSeats(state, ctx.controller, order);
  return [chooser === undefined ? ctx.controller : seatOfPlayer(state, ctx, chooser, events)];
}

/** Whether `condition` holds now (364.3, 359.3.f.2). */
export function evaluateCondition(
  state: GameState,
  condition: Condition,
  ctx: EvalContext,
): boolean {
  switch (condition.kind) {
    case "all":
      return condition.conditions.every((c) => evaluateCondition(state, c, ctx));
    case "any":
      return condition.conditions.some((c) => evaluateCondition(state, c, ctx));
    case "not":
      return !evaluateCondition(state, condition.condition, ctx);
    case "count":
      return compare(objectsMatching(state, condition.filter, ctx).length, condition.compare);
    case "sumMight": {
      let total = 0;
      for (const id of objectsMatching(state, condition.filter, ctx)) {
        const instance = instanceOf(state, id);
        if (!instance) continue;
        const def = defOf(ctx, instance);
        if (def.type !== "unit") continue;
        total += mightOf(state, ctx, id, def, locateCard(state, id));
      }
      return compare(total, condition.compare);
    }
    case "countCompare":
      return compare(objectsMatching(state, condition.left, ctx).length, {
        op: condition.op,
        value: objectsMatching(state, condition.right, ctx).length,
      });
    case "source":
      return ctx.source !== null && matchesFilter(state, ctx.source, condition.filter, ctx);
    case "showdown":
      return state.showdown !== null;
    case "turn":
      return (state.turn.turnPlayer === ctx.controller) === (condition.whose === "yours");
    case "phase": {
      if (state.turn.phase !== condition.phase) return false;
      if (condition.whose === undefined) return true;
      return state.turn.turnPlayer === seatOf(ctx, condition.whose);
    }
    case "boundIs": {
      const value = bound(ctx, condition);
      return !Array.isArray(value) && value === condition.value;
    }
    case "bound":
    case "dealtLethal": {
      // `dealtLethal` is a binding of the units a Deal dealt lethal damage to (#148).
      const value = bound(ctx, condition);
      if (typeof value === "number") return value !== 0;
      return typeof value === "string" || value.length > 0;
    }
    case "handSize":
      return compare(state.players[seatOf(ctx, condition.whose)].hand.length, condition.compare);
    case "points":
      return compare(state.players[seatOf(ctx, condition.whose)].points, condition.compare);
    case "paidAdditional": {
      const paid = ctx.paidAdditional ?? [];
      return condition.id === undefined ? paid.length > 0 : paid.includes(condition.id);
    }
    case "sourceEmpowered":
      return ctx.source !== null && state.cards[ctx.source]?.empowered === true;
    case "boundEmpowered": {
      const value = bound(ctx, condition);
      if (typeof value === "number" || typeof value === "string") {
        throw new InternalEngineError(`"${condition.bound}" is not a set of objects`);
      }
      return value.some((id) => state.cards[id]?.empowered === true);
    }
    case "sourceBuffed":
      return ctx.source !== null && (state.cards[ctx.source]?.counters?.buff ?? 0) > 0;
    case "unitDiedThisTurn": {
      const seat = seatOf(ctx, condition.whose);
      return condition.during === "beginningPhase"
        ? state.unitDeathsDuringBeginningThisTurn[seat] > 0
        : state.unitDeathsThisTurn[seat] > 0;
    }
    case "controlEventBattlefield": {
      const id = ctx.eventBattlefield;
      if (id === undefined) return false;
      const battlefield = state.battlefields.find((candidate) => candidate.card === id);
      return battlefield?.controller === seatOf(ctx, condition.whose);
    }
    case "attacker":
      return ctx.eventAttacker !== undefined && ctx.eventAttacker === ctx.controller;
    case "xp":
      return compare(state.players[seatOf(ctx, condition.whose)].xp ?? 0, condition.compare);
    case "youPlayedAnotherCardThisTurn":
      // 812.1.c: a card other than the source, Finalized by you this turn.
      return state.finalizedThisTurn[ctx.controller].some(
        (id, index) =>
          (id ?? state.hiddenFinalizedCards?.[ctx.controller][index] ?? null) !== ctx.source,
      );
    case "movedTimesThisTurn": {
      const count =
        ctx.source !== null && Object.hasOwn(state.cards, ctx.source)
          ? (state.cards[ctx.source]!.movesThisTurn ?? 0)
          : 0;
      return compare(count, condition.compare);
    }
    case "combatResult": {
      const result = ctx.eventCombatResult;
      if (result === undefined) return false;
      if (condition.result === "noResult") return result === "noResult";
      if (result === "noResult") return false;
      const won = result.winner === ctx.controller;
      return condition.result === "win" ? won : !won;
    }
    case "excessDamageAssigned": {
      const seat = seatOf(ctx, condition.whose);
      const ongoing =
        ctx.eventBattlefield !== undefined && state.showdown?.battlefield === ctx.eventBattlefield
          ? state.showdown.combat
          : null;
      const last =
        ongoing === null &&
        ctx.eventBattlefield !== undefined &&
        state.lastCombat?.battlefield === ctx.eventBattlefield
          ? state.lastCombat
          : undefined;
      const excess =
        ctx.eventExcessDamage?.[seat] ??
        (ongoing !== null ? (ongoing.excessDamage?.[seat] ?? 0) : (last?.excessDamage[seat] ?? 0));
      return compare(excess, condition.compare);
    }
    case "playOrigin": {
      const origin =
        ctx.eventOrigin ?? (ctx.source !== null ? playOriginOf(state, ctx.source) : null);
      if (origin === null) return false;
      return condition.different === true
        ? origin !== condition.origin
        : origin === condition.origin;
    }
  }
}

/* ---------------------------------------------------------------- */
/*  Amounts                                                         */
/* ---------------------------------------------------------------- */

/**
 * How much `amount` is worth now. "Up to N" and "any number" are the most the
 * chooser may pick (N, and `Infinity`); the choice itself is the executor's.
 * A `{ bound }` reads the size of a bound set or the bound number; one that
 * was never bound is an engine bug and throws.
 */
export function evaluateAmount(state: GameState, amount: Amount, ctx: EvalContext): number {
  if (typeof amount === "number") return amount;
  if (amount === "any") return Number.POSITIVE_INFINITY;
  if ("upTo" in amount) return amount.upTo;
  if ("countOf" in amount) return objectsMatching(state, amount.countOf, ctx).length;
  if ("highestMightOf" in amount) {
    let highest = 0;
    for (const id of objectsMatching(state, amount.highestMightOf, ctx)) {
      const instance = instanceOf(state, id);
      if (!instance) continue;
      const def = defOf(ctx, instance);
      if (def.type !== "unit") continue;
      const might = mightOf(state, ctx, id, def, locateCard(state, id));
      if (might > highest) highest = might;
    }
    return highest;
  }
  if ("playedThisTurn" in amount) {
    const seat = amount.playedThisTurn === "you" ? ctx.controller : opponentOf(ctx.controller);
    return state.finalizedThisTurn[seat].length;
  }
  const value = bound(ctx, amount);
  if (typeof value === "string") {
    throw new InternalEngineError(`"${amount.bound}" is a player, not an amount`);
  }
  return typeof value === "number" ? value : value.length;
}
