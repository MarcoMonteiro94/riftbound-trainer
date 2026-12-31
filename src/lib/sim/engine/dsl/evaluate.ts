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

import { readable } from "../readable";
import { costOfCard } from "../card-cost";
import { InternalEngineError } from "../errors";
import { hasKeyword, keywordValue } from "../keywords";
import { allEffects, mightForReference } from "../layers";
import { EVALUATE_EFFECTS, UNTARGETABLE_EFFECTS } from "../effect-filters";
import { victoryScoreOf } from "../points";
import { locationOf } from "../query";
import { HIDDEN_DEF_ID } from "../projection";
import { tagsOf } from "../tags";
import { turnCounterValue } from "../turn-counters";
import type { EngineRules } from "../chain";
import {
  isPrintedUnitGear,
  isUnitGear,
  isUnitLike,
  opponentOf,
  cardInstanceId,
  type ChainItem,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstance,
  type CardInstanceId,
  type CardType,
  type ContinuousEffect,
  type CombatResult,
  type Cost,
  type GameEvent,
  type GameState,
  type Location,
  type PlayOrigin,
  type Seat,
} from "../types";
import { locateCard, locatorOf, playOriginOf, type CardLocation } from "../zones";
import {
  isDynamicAmount,
  type Amount,
  type AttributeExpr,
  type AttributeOperand,
  type BoundComparison,
  type BoundRef,
  type FixedAmount,
  type NumberComparison,
  type ObjectValueRef,
} from "./amount";
import type { ChooserExpr, Condition, PlayerExpr, SeatOrder, Whose } from "./condition";
import type { EffectOp, ResolvedEffectOp } from "./effect-ops";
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
  /** O Equipment dono do Effect Text anexado em execução (435.1.c); só nas passivas dele. */
  readonly linkSource?: CardInstanceId;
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
  /** The kind of source of a replaceable event, read by `eventSourceType`. */
  readonly eventSourceType?: "spell" | "ability";
  /** The player responsible for a replaceable event, read by `eventBy`. */
  readonly eventBy?: Seat;
  /** The numeric amount of a replaceable event, read by `eventAmount`. */
  readonly eventAmount?: number;
  /** How many cards the triggering draw event drew, for `handSize.excludingEvent`. */
  readonly eventCardCount?: number;
  /** Whether the causing spell/ability chose the event's subject, read by `eventChooses`. */
  readonly eventChooses?: boolean;
  /** The attacker of the Combat a `combatTie` event names, read by `attacker`. */
  readonly eventAttacker?: Seat;
  /** Where the triggering card was played from (`cardPlayed.origin`), read by `playOrigin`. */
  readonly eventOrigin?: PlayOrigin;
  /**
   * 420.4.a: the card whose play completed its resolution, when it already left
   * the Chain: filters that read the played card (paid cost, chosen targets,
   * play origin, default zone for a spell) read it here.
   */
  readonly playedCard?: {
    readonly id: CardInstanceId;
    readonly controller: Seat;
    readonly origin?: PlayOrigin;
    readonly paidCost?: Cost;
    readonly chosen: readonly CardInstanceId[];
  };
  /** The Combat Result of the triggering `combatEnded`, read by `combatResult`. */
  readonly eventCombatResult?: CombatResult;
  /** Excess Combat Damage of the triggering Combat, read by `excessDamageAssigned`. */
  readonly eventExcessDamage?: Readonly<Record<Seat, number>>;
  /** The Location kind an `enterBoard` event enters, read by `playedTo` in a replacement filter. */
  readonly playedTo?: "base" | "battlefield";
  /** The printed additional costs the play paid (`paidAdditional`, 356.2). */
  readonly paidAdditional?: readonly string[];
  /** 468: the excess damage the triggering event (or combat) assigned, if any. */
  readonly excessDamage?: number;
  /**
   * 359.3: dynamic values snapshotted when this effect began resolving, keyed
   * by the expression and the bound values it read. A pass through them
   * (`snapshotAmounts`) fixes the values for every step of the effect.
   */
  readonly snapshots?: Readonly<Record<string, number>>;
  /**
   * The source's Location when it triggered or left the board: `here` falls
   * back to it when the source is no longer on the board (Deathknell, 383.2.c.3).
   */
  readonly sourceLocation?: Location;
  /** 811.1.d: the battlefield choices are restricted to (`hidden-restriction.ts`). */
  readonly hiddenAt?: CardInstanceId;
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

/** The first object a value reference names (`self` or the first bound object); null when none. */
function refObjectId(ctx: EvalContext, ref: ObjectValueRef): CardInstanceId | null {
  if (ref === "self") return ctx.source;
  const value = bound(ctx, ref);
  if (typeof value === "number" || typeof value === "string") {
    throw new InternalEngineError(`"${ref.bound}" is not a set of objects`);
  }
  return value[0] ?? null;
}

/** How many times `id` is Empowered: `empowerTimes`, or 1 for a legacy `empowered` object. */
export function empowerTimesOf(state: GameState, id: CardInstanceId | null): number {
  if (id === null) return 0;
  const card = state.cards[id];
  if (card === undefined) return 0;
  if (card.empowerTimes !== undefined) return card.empowerTimes;
  return card.empowered === true ? 1 : 0;
}

/** A stable JSON string for an AST value, so snapshot keys never depend on key insertion order. */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(",")}}`;
}

/** Every `{ bound: name }` an expression reads. */
function boundNamesOf(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) boundNamesOf(item, out);
    return out;
  }
  if (typeof value !== "object" || value === null) return out;
  for (const [key, child] of Object.entries(value)) {
    if (key === "bound" && typeof child === "string") out.add(child);
    else boundNamesOf(child, out);
  }
  return out;
}

/**
 * The key of a dynamic value in `EvalContext.snapshots`: the expression, the
 * source and controller it is read for, and the bound values it reads.
 */
export function snapshotKey(expression: unknown, ctx: EvalContext): string {
  const refs = [...boundNamesOf(expression)]
    .sort()
    .map((name) => [name, Object.hasOwn(ctx.bindings, name) ? ctx.bindings[name] : null]);
  return stableStringify({
    expression,
    source: ctx.source,
    controller: ctx.controller,
    refs,
  });
}

const AMOUNT_MARKERS = [
  "countOf",
  "highestMightOf",
  "playedThisTurn",
  "mightOf",
  "costOf",
  "damageOn",
  "assaultOf",
  "shieldOf",
  "negate",
  "countersOn",
  "points",
  "heldPointsThisTurn",
  "turnCount",
  "tagsAmong",
  "excessDamage",
  "empowerTimesOf",
  "dealtDamageThisTurn",
  "attachmentMightOf",
  "countOfSeats",
] as const;

/** The amount expression an object attribute read stands for. */
function attributeAmount(expr: AttributeExpr): FixedAmount {
  switch (expr.attribute) {
    case "might":
      return { mightOf: expr.of };
    case "cost":
      return { costOf: expr.of };
    case "damage":
      return { damageOn: expr.of };
    case "assault":
      return { assaultOf: expr.of };
    case "counters":
      return {
        countersOn: expr.of,
        ...(expr.counter === undefined ? {} : { counter: expr.counter }),
      };
  }
}

/** Collect the dynamic amounts of a program (including synthetic bound comparisons). */
function collectSnapshotExpressions(value: unknown, out: unknown[], seen: Set<unknown>): void {
  if (Array.isArray(value)) {
    for (const item of value) collectSnapshotExpressions(item, out, seen);
    return;
  }
  if (typeof value !== "object" || value === null || seen.has(value)) return;
  seen.add(value);
  const record = value as Record<string, unknown>;
  // A `{ live: … }` amount is read when its step runs, never snapshotted.
  if (Object.hasOwn(record, "live")) return;
  if (AMOUNT_MARKERS.some((key) => Object.hasOwn(record, key))) out.push(value);
  const mightVsBound = record.mightVsBound as BoundComparison | undefined;
  if (mightVsBound !== undefined && typeof mightVsBound === "object") {
    out.push({ mightOf: mightVsBound.bound });
  }
  const costVsBound = record.costVsBound as BoundComparison | undefined;
  if (costVsBound !== undefined && typeof costVsBound === "object") {
    out.push({ costOf: costVsBound.bound });
  }
  if (
    typeof record.costAtMostMightOf === "string" ||
    typeof record.costAtMostMightOf === "object"
  ) {
    out.push({ mightOf: record.costAtMostMightOf });
  }
  const costVsMight = record.costVsMight as { of?: ObjectValueRef } | undefined;
  if (costVsMight !== undefined && typeof costVsMight === "object") {
    out.push({ mightOf: costVsMight.of ?? "self" });
  }
  if (record.kind === "attributeCompare") {
    for (const side of [record.left, record.right]) {
      if (typeof side === "object" && side !== null)
        out.push(attributeAmount(side as AttributeExpr));
    }
  }
  for (const child of Object.values(record)) collectSnapshotExpressions(child, out, seen);
}

/**
 * 359.3: read every dynamic value of `program` that only needs what is already
 * bound now, so the effect keeps those values for all its steps. Values that
 * read a binding made during resolution (a discard, a sacrifice) are read when
 * the step that uses them runs instead.
 */
export function snapshotAmounts(
  state: GameState,
  program: unknown,
  ctx: EvalContext,
): Record<string, number> {
  const expressions: unknown[] = [];
  collectSnapshotExpressions(program, expressions, new Set());
  const snapshots: Record<string, number> = {};
  const bare: EvalContext = { ...ctx, snapshots: undefined };
  for (const expression of expressions) {
    const names = [...boundNamesOf(expression)];
    if (!names.every((name) => Object.hasOwn(ctx.bindings, name))) continue;
    const key = snapshotKey(expression, ctx);
    if (Object.hasOwn(snapshots, key)) continue;
    try {
      const value = evaluateAmount(state, expression as Amount, bare);
      if (Number.isFinite(value)) snapshots[key] = value;
    } catch (error) {
      if (!(error instanceof InternalEngineError)) throw error;
    }
  }
  return snapshots;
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

/** The Location a card is at from its CardLocation, without locating it again. */
function locationAt(state: GameState, where: CardLocation | null): Location | null {
  if (where?.zone === "base") return { kind: "base", seat: where.seat };
  if (where?.zone === "battlefield") {
    return { kind: "battlefield", id: state.battlefields[where.battlefield]!.card };
  }
  return null;
}

function isRecalledGear(state: GameState, ctx: EvalContext): boolean {
  if (ctx.sourceType !== "ability" || ctx.source === null) return false;
  const instance = instanceOf(state, ctx.source);
  return (
    instance !== undefined &&
    defOf(ctx, instance).type === "gear" &&
    locateCard(state, ctx.source)?.zone === "base"
  );
}

/**
 * Where "here" is (359.3.f.1): the source's Location, or the battlefield when
 * the source is one. Null when the source is nowhere on the board. `lookup`
 * reuses the caller's location index when it has one.
 */
function hereOf(
  state: GameState,
  ctx: EvalContext,
  lookup?: (id: CardInstanceId) => CardLocation | null,
): Location | null {
  // 811.1.d.3: gear played from face down to a battlefield is recalled by the
  // Cleanup before its play effect resolves (459.1); "here" is still where it
  // was played.
  if (ctx.hiddenAt !== undefined && isRecalledGear(state, ctx)) {
    return { kind: "battlefield", id: ctx.hiddenAt };
  }
  if (ctx.source !== null && instanceOf(state, ctx.source)) {
    const where = lookup === undefined ? locateCard(state, ctx.source) : lookup(ctx.source);
    if (where?.zone === "battlefieldCard") {
      return { kind: "battlefield", id: state.battlefields[where.battlefield]!.card };
    }
    const here = locationAt(state, where);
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
  effects?: readonly ContinuousEffect[],
): number {
  if (onBoard(where)) {
    return mightForReference(state, ctx.defs, id, ctx.rules.effectProviders, effects);
  }
  return def.might ?? 0;
}

/** 710–711: the Might `id` reads now (effective on the board, printed elsewhere), 0 when absent. */
export function mightOfObject(state: GameState, ctx: EvalContext, id: CardInstanceId): number {
  const instance = instanceOf(state, id);
  if (!instance) return 0;
  const def = defOf(ctx, instance);
  if (!isUnitLike(state, def, id)) return 0;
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
  /**
   * Só para chamadores que leem um estado que não muda durante a varredura
   * (`objectsMatching`): `locatorOf(state)` e os efeitos contínuos derivados
   * uma vez, em vez de uma vez por objeto (#599).
   */
  readonly locate?: (id: CardInstanceId) => CardLocation | null;
  readonly effects?: () => readonly ContinuousEffect[];
}

/** `locateCard`, pelo índice de `options.locate` quando o chamador passou um. */
function locate(state: GameState, id: CardInstanceId, options: MatchOptions): CardLocation | null {
  return options.locate === undefined ? locateCard(state, id) : options.locate(id);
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
    filter.namedTag !== undefined ||
    filter.namedCard !== undefined ||
    filter.keyword !== undefined ||
    filter.might !== undefined ||
    filter.mightVsBound !== undefined ||
    filter.mightBelowSource !== undefined ||
    filter.mighty !== undefined ||
    filter.cost !== undefined ||
    filter.costVsBound !== undefined ||
    filter.powerCost !== undefined ||
    filter.exhausted !== undefined ||
    filter.stunned !== undefined ||
    filter.buffed !== undefined ||
    filter.empowered !== undefined ||
    filter.damaged !== undefined ||
    filter.token === true ||
    filter.battlefieldStatus !== undefined ||
    filter.domain !== undefined ||
    filter.withinDomains !== undefined ||
    filter.inCombat !== undefined ||
    filter.inCombatWith !== undefined ||
    filter.chosenBy !== undefined ||
    filter.inShowdown !== undefined ||
    filter.occupied !== undefined ||
    filter.occupiedByUnits !== undefined ||
    filter.playedTo !== undefined ||
    filter.attached !== undefined ||
    filter.attachedTo !== undefined ||
    filter.hasAttached !== undefined ||
    filter.equipped !== undefined ||
    filter.sameControllerAs !== undefined ||
    filter.attacking !== undefined ||
    filter.role !== undefined ||
    filter.alone !== undefined ||
    filter.totalMightBelowSource !== undefined ||
    filter.notAtEventLocation !== undefined ||
    filter.movedThisTurn !== undefined ||
    filter.atSourceBattlefield !== undefined ||
    filter.costAtMostMightOf !== undefined ||
    filter.costVsMight !== undefined ||
    filter.conqueredThisTurn !== undefined ||
    filter.playedFromHand !== undefined ||
    filter.playedFrom !== undefined ||
    filter.playOrigin !== undefined ||
    filter.name !== undefined ||
    filter.supertype !== undefined ||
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
  const where = locate(state, objectId, options);
  const lookup = options.locate ?? ((id: CardInstanceId) => locateCard(state, id));

  const types =
    filter.type === undefined
      ? null
      : typeof filter.type === "string"
        ? [filter.type]
        : filter.type;
  if (
    types !== null &&
    !types.includes(def.type) &&
    !(types.includes("unit") && (isPrintedUnitGear(def) || isUnitGear(state, objectId)))
  ) {
    return false;
  }
  if (filter.name !== undefined && def.name !== filter.name) return false;
  if (filter.supertype !== undefined && def.supertype !== filter.supertype) return false;
  if (filter.defId !== undefined && instance.defId !== filter.defId) return false;
  if (filter.zone !== undefined) {
    if (!inZone(where, filter.zone)) return false;
  } else if (!options.anyZone && filter.type === undefined && filter.anyOf !== undefined) {
    // The branches of `anyOf` name their own types/zones: each branch applies
    // the usual zone of 355.9.a (a facedown card can match a branch with an
    // explicit `zone: "facedown"` even though its type is `unit`).
  } else if (
    !options.anyZone &&
    !inDefaultZone(state, objectId, def.type, where) &&
    ctx.playedCard?.id !== objectId
  ) {
    return false;
  }

  if (filter.controller !== undefined) {
    const controller =
      ctx.playedCard?.id === objectId
        ? ctx.playedCard.controller
        : controllerOfObject(state, instance, where);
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
      where?.zone === "battlefieldCard"
        ? null
        : where?.zone === "facedown"
          ? ({ kind: "battlefield", id: state.battlefields[where.battlefield]!.card } as Location)
          : (locationAt(state, where) as Location | null);
    if (at === null) return false;
    if (filter.location === "here") {
      const here = hereOf(state, ctx, lookup);
      if (here === null || !sameLocation(at, here)) return false;
    } else if (filter.location === "hereBattlefield") {
      const here = hereOf(state, ctx, lookup);
      if (here?.kind !== "battlefield" || at.kind !== "battlefield" || at.id !== here.id) {
        return false;
      }
    } else if (at.kind !== filter.location) {
      return false;
    }
  }

  if (filter.atEventBattlefield !== undefined) {
    if (ctx.eventBattlefield === undefined) return false;
    if (where?.zone === "battlefieldCard") {
      // A battlefield card is "at" the event's battlefield when it is that battlefield.
      if (objectId !== ctx.eventBattlefield) return false;
    } else {
      const at = locationAt(state, where) as Location | null;
      if (at?.kind !== "battlefield" || at.id !== ctx.eventBattlefield) return false;
    }
  }

  if (filter.atEventLocation !== undefined) {
    const at =
      where?.zone === "battlefieldCard" ? null : (locationAt(state, where) as Location | null);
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
  if (filter.notAtEventLocation !== undefined) {
    const matchesLocation = (loc: Location | undefined): boolean => {
      if (loc === undefined) return false;
      if (where?.zone === "battlefieldCard") {
        const card = state.battlefields[where.battlefield]?.card;
        return loc.kind === "battlefield" && loc.id === card;
      }
      const at = locationAt(state, where);
      return at !== null && sameLocation(at, loc);
    };
    const { eventFrom: from, eventTo: to } = ctx;
    const matches =
      filter.notAtEventLocation === "from"
        ? matchesLocation(from)
        : filter.notAtEventLocation === "to"
          ? matchesLocation(to)
          : matchesLocation(from) || matchesLocation(to);
    if (matches) return false;
  }

  if (filter.at !== undefined) {
    const at =
      where?.zone === "battlefieldCard" ? null : (locationAt(state, where) as Location | null);
    if (at?.kind !== "battlefield") return false;
    if (!boundObjects(ctx, filter.at).some((field) => String(field) === String(at.id))) {
      return false;
    }
  }

  if (filter.atLocationOf !== undefined) {
    const at =
      where?.zone === "battlefieldCard" ? null : (locationAt(state, where) as Location | null);
    if (at === null) return false;
    const matches = boundObjects(ctx, filter.atLocationOf).some((ref) => {
      if (!Object.hasOwn(state.cards, ref)) return false;
      const other = locationAt(state, lookup(ref));
      return other !== null && sameLocation(at, other);
    });
    if (!matches) return false;
  }

  const tags =
    filter.tags !== undefined || filter.namedTag !== undefined
      ? tagsOf(state, ctx.defs, objectId, ctx.rules.effectProviders, options.effects?.())
      : undefined;
  if (filter.tags !== undefined && !filter.tags.every((tag) => tags!.includes(tag))) {
    return false;
  }
  if (filter.namedTag !== undefined) {
    const source = ctx.source === null ? undefined : instanceOf(state, ctx.source);
    const named = source?.namedTag;
    if ((named !== undefined && tags!.includes(named)) !== filter.namedTag) return false;
  }
  if (filter.namedCard !== undefined) {
    const source = ctx.source === null ? undefined : instanceOf(state, ctx.source);
    const named = source?.namedCard;
    if ((named !== undefined && def.name === named) !== filter.namedCard) return false;
  }
  if (filter.domain !== undefined && !def.domains.includes(filter.domain)) return false;
  if (filter.withinDomains === true) {
    const identity = new Set<string>();
    for (const legend of state.players[ctx.controller].legendZone) {
      for (const domain of ctx.defs[state.cards[legend]!.defId]?.domains ?? [])
        identity.add(domain);
    }
    if (!def.domains.every((domain) => identity.has(domain))) return false;
  }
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
  if (filter.movedThisTurn !== undefined) {
    const moved = (state.cards[objectId]?.movesThisTurn ?? 0) > 0;
    if (moved !== filter.movedThisTurn) return false;
  }
  if (filter.atSourceBattlefield === true) {
    if (where?.zone !== "battlefieldCard") return false;
    const here = hereOf(state, ctx, lookup);
    if (here?.kind !== "battlefield") return false;
    if (here.id !== state.battlefields[where.battlefield]!.card) return false;
  }
  if (filter.inShowdown !== undefined) {
    const at =
      where?.zone === "battlefieldCard"
        ? { kind: "battlefield" as const, id: state.battlefields[where.battlefield]!.card }
        : locationAt(state, where);
    const inShowdown =
      state.showdown !== null && at?.kind === "battlefield" && at.id === state.showdown.battlefield;
    if (inShowdown !== filter.inShowdown) return false;
  }
  if (filter.occupied !== undefined) {
    if (where?.zone !== "battlefieldCard") return false;
    if (state.battlefields[where.battlefield]!.units.length > 0 !== filter.occupied) {
      return false;
    }
  }
  if (filter.occupiedByUnits !== undefined) {
    if (where?.zone !== "battlefieldCard") return false;
    const wanted =
      filter.occupiedByUnits === "friendly" ? ctx.controller : opponentOf(ctx.controller);
    const field = state.battlefields[where.battlefield]!;
    if (!field.units.some((id) => state.cards[id]?.controller === wanted)) return false;
  }
  if (filter.totalMightBelowSource !== undefined) {
    if (where?.zone !== "battlefieldCard" || ctx.source === null) return false;
    const sourceInstance = instanceOf(state, ctx.source);
    if (sourceInstance === undefined) return false;
    const sourceDef = defOf(ctx, sourceInstance);
    if (!isUnitLike(state, sourceDef, ctx.source)) return false;
    const effects = options.effects?.();
    const sourceMight = mightOf(state, ctx, ctx.source, sourceDef, lookup(ctx.source), effects);
    const wanted =
      filter.totalMightBelowSource === "friendly" ? ctx.controller : opponentOf(ctx.controller);
    let total = 0;
    for (const id of state.battlefields[where.battlefield]!.units) {
      const unit = instanceOf(state, id);
      if (unit === undefined) continue;
      const unitDef = defOf(ctx, unit);
      if (!isUnitLike(state, unitDef, id) || unit.controller !== wanted) continue;
      total += mightOf(state, ctx, id, unitDef, lookup(id), effects);
    }
    if (!(sourceMight > total)) return false;
  }
  if (filter.alone !== undefined) {
    if (!isUnitLike(state, def, objectId)) return false;
    const at = where?.zone === "battlefieldCard" ? null : locationAt(state, where);
    if (at === null) return false;
    const controller = controllerOfObject(state, instance, where);
    if (controller === null) return false;
    const units =
      at.kind === "base"
        ? state.players[at.seat].base
        : (state.battlefields.find((bf) => bf.card === at.id)?.units ?? []);
    const hasOther = units.some((id) => {
      if (id === objectId) return false;
      const other = instanceOf(state, id);
      if (other === undefined) return false;
      if (!isUnitLike(state, defOf(ctx, other), id) || other.controller !== controller)
        return false;
      return true;
    });
    if (hasOther === filter.alone) return false;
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
  const playedOrigin =
    ctx.playedCard?.id === objectId
      ? (ctx.playedCard.origin ?? null)
      : playOriginOf(state, objectId);
  if (filter.playedFromHand !== undefined) {
    if (playedOrigin === null) return false;
    if ((playedOrigin === "hand") !== filter.playedFromHand) return false;
  }
  if (filter.playedFrom !== undefined) {
    if (playedOrigin === null || playedOrigin !== filter.playedFrom) return false;
  }
  if (filter.playOrigin !== undefined) {
    if (playedOrigin === null || playedOrigin !== filter.playOrigin) return false;
  }
  // Printed, granted and removed keywords (801.3, layer 3).
  if (
    filter.keyword !== undefined &&
    !hasKeyword(
      state,
      ctx.defs,
      objectId,
      filter.keyword,
      ctx.rules.effectProviders,
      options.effects?.(),
    )
  ) {
    return false;
  }

  if (
    filter.might !== undefined ||
    filter.mightVsBound !== undefined ||
    filter.mightBelowSource !== undefined ||
    filter.mighty !== undefined
  ) {
    if (!isUnitLike(state, def, objectId)) return false;
    const might = mightOf(state, ctx, objectId, def, where, options.effects?.());
    if (filter.might !== undefined && !compare(might, filter.might)) return false;
    if (filter.mightVsBound !== undefined) {
      const boundMight = evaluateAmount(state, { mightOf: filter.mightVsBound.bound }, ctx);
      const value = boundMight + (filter.mightVsBound.offset ?? 0);
      if (!compare(might, { op: filter.mightVsBound.op, value })) return false;
    }
    if (filter.mightBelowSource === true) {
      if (ctx.source === null) return false;
      if (!(might < mightOfObject(state, ctx, ctx.source))) return false;
    }
    if (filter.mighty !== undefined && might >= MIGHTY_THRESHOLD !== filter.mighty) return false;
  }
  if (
    filter.cost !== undefined ||
    filter.costVsBound !== undefined ||
    filter.costAtMostMightOf !== undefined ||
    filter.costVsMight !== undefined ||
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
    if (filter.costVsBound !== undefined) {
      const boundEnergy = evaluateAmount(state, { costOf: filter.costVsBound.bound }, ctx);
      const value = boundEnergy + (filter.costVsBound.offset ?? 0);
      if (!compare(cost.energy, { op: filter.costVsBound.op, value })) return false;
    }
    if (filter.costAtMostMightOf !== undefined) {
      const might = evaluateAmount(state, { mightOf: filter.costAtMostMightOf }, ctx);
      if (cost.energy > might) return false;
    }
    if (filter.costVsMight !== undefined) {
      const might = evaluateAmount(state, { mightOf: filter.costVsMight.of ?? "self" }, ctx);
      const value = might + (filter.costVsMight.offset ?? 0);
      if (!compare(cost.energy, { op: filter.costVsMight.op, value })) return false;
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
    if (ctx.playedCard?.id === objectId) {
      if (!ctx.playedCard.chosen.some((id) => matchesFilter(state, id, filter.chosen!, ctx))) {
        return false;
      }
    } else {
      const item = cardItemOf(state, objectId);
      if (item === undefined || !hasChosenMatching(state, item, filter.chosen, ctx)) return false;
    }
  }
  if (filter.paidCost !== undefined || filter.paidPowerCost !== undefined) {
    if (ctx.playedCard?.id === objectId) {
      const paid = ctx.playedCard.paidCost;
      if (paid === undefined) return false;
      if (filter.paidCost !== undefined && !compare(paid.energy, filter.paidCost)) return false;
      if (filter.paidPowerCost !== undefined && !compare(paid.power.length, filter.paidPowerCost)) {
        return false;
      }
    } else {
      const item = cardItemOf(state, objectId);
      if (item === undefined || !paidCostMatches(item, filter)) return false;
    }
  }
  if (filter.exhausted !== undefined && instance.exhausted !== filter.exhausted) return false;
  if (filter.stunned !== undefined && (instance.stunned === true) !== filter.stunned) {
    return false;
  }
  if (filter.buffed !== undefined && (instance.counters?.buff ?? 0) > 0 !== filter.buffed) {
    return false;
  }
  if (filter.empowered !== undefined && (instance.empowered === true) !== filter.empowered) {
    return false;
  }
  if (filter.damaged !== undefined) {
    if (!isUnitLike(state, def, objectId)) return false;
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
  if (filter.attachedTo !== undefined) {
    const top = instance.attachedTo;
    if (top === undefined) return false;
    if (filter.attachedTo === "self") {
      if (top !== ctx.source) return false;
    } else if (!boundObjects(ctx, filter.attachedTo).includes(top)) {
      return false;
    }
  }
  if (filter.hasAttached !== undefined) {
    const refs =
      filter.hasAttached === "self"
        ? ctx.source === null
          ? []
          : [ctx.source]
        : boundObjects(ctx, filter.hasAttached);
    const has = refs.some((ref) => {
      const attachment = instanceOf(state, ref);
      return (
        attachment !== undefined &&
        attachment.attachedTo === objectId &&
        (instance.attachments ?? []).includes(ref)
      );
    });
    if (!has) return false;
  }
  if (filter.equipped !== undefined) {
    if (!isUnitLike(state, def, objectId)) return false;
    const equipped = (instance.attachments ?? []).some((attachmentId) => {
      const attachment = instanceOf(state, attachmentId);
      if (attachment === undefined || attachment.attachedTo !== objectId) return false;
      const attachmentDef = defOf(ctx, attachment);
      if (attachmentDef.type !== "gear") return false;
      return tagsOf(
        state,
        ctx.defs,
        attachmentId,
        ctx.rules.effectProviders,
        options.effects?.(),
      ).includes("Equipment");
    });
    if (equipped !== filter.equipped) return false;
  }
  if (filter.sameControllerAs !== undefined) {
    const controller = controllerOfObject(state, instance, where);
    if (controller === null) return false;
    const same = boundObjects(ctx, filter.sameControllerAs).some((ref) => {
      const other = instanceOf(state, ref);
      if (other === undefined || other.defId === HIDDEN_DEF_ID) return false;
      const otherWhere = locate(state, ref, options);
      return controllerOfObject(state, other, otherWhere) === controller;
    });
    if (!same) return false;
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
  effects?: readonly ContinuousEffect[],
  where?: CardLocation | null,
): boolean {
  const instance = instanceOf(state, objectId);
  if (!instance) return false;
  const at = where === undefined ? locateCard(state, objectId) : where;
  const controller = controllerOfObject(state, instance, at);
  return (
    effects ?? allEffects(state, ctx.defs, ctx.rules.effectProviders, UNTARGETABLE_EFFECTS)
  ).some(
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
  // #1453: a varredura só lê; num rascunho, cada acesso passaria por um trap do Immer.
  // Os efeitos continuam vindo do rascunho, que é o que o cache de `allEffects` reconhece.
  const plain = readable(state);
  // Os efeitos contínuos são derivados uma vez por chamada, não por objeto (#599).
  let derived: readonly ContinuousEffect[] | undefined;
  const effects = () =>
    (derived ??= allEffects(state, ctx.defs, ctx.rules.effectProviders, EVALUATE_EFFECTS));
  const scan: MatchOptions = { locate: locatorOf(plain), effects };
  const untargetable = (id: CardInstanceId) =>
    isUntargetable(plain, id, ctx, effects(), scan.locate!(id));
  return [
    ...Object.keys(plain.cards).map(cardInstanceId),
    ...plain.chain.items
      .filter((item) => item.kind === "ability")
      .map((item) => cardInstanceId(item.id)),
  ].filter(
    (id) =>
      matchesFilter(plain, id, filter, ctx, scan) &&
      !(options.targeting === true && untargetable(id)),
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
    // 186.1: um token morto deixou de existir; quem o controlava consta no `lookBack`
    // do `unitKilled` (o bind de `kill` guarda o id novo, no Trash, que não existe mais).
    const lookedBack = killedTokenController(events, value);
    if (lookedBack !== null) return lookedBack;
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
 * O controlador que um token morto tinha ao morrer: o `unitKilled` de um dos
 * `ids` (o id do bind de `kill` é o `trashId`) leva o `lookBack` com o token como
 * estava no board. Nulo quando nenhum deles é um token morto neste lote de eventos.
 */
function killedTokenController(
  events: readonly GameEvent[] | undefined,
  ids: readonly CardInstanceId[],
): Seat | null {
  if (events === undefined) return null;
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i]!;
    if (event.kind !== "unitKilled" || event.lookBack === undefined) continue;
    if (ids.includes(event.trashId) || ids.includes(event.unit)) {
      return event.lookBack.card.controller;
    }
  }
  return null;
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
    case "countAtLocation": {
      const locations: Location[] = [];
      if (condition.atLocationOf === undefined) {
        const here = hereOf(state, ctx);
        if (here !== null) locations.push(here);
      } else {
        for (const id of boundObjects(ctx, condition.atLocationOf)) {
          if (!Object.hasOwn(state.cards, id)) continue;
          if (state.cards[id]!.defId === HIDDEN_DEF_ID) continue;
          const where = locationOf(state, id);
          if (where !== null) locations.push(where);
        }
      }
      if (locations.length === 0) return false;
      const count = objectsMatching(state, condition.filter, ctx).filter((id) => {
        const at = locationOf(state, id);
        return at !== null && locations.some((location) => sameLocation(at, location));
      }).length;
      return compare(count, condition.compare);
    }
    case "battlefieldWithUnits": {
      const controller = seatOf(ctx, condition.whose);
      return state.battlefields.some((bf) => {
        if (bf.controller !== controller) return false;
        const count = bf.units.filter((id) =>
          matchesFilter(state, id, condition.filter, ctx),
        ).length;
        return compare(count, condition.compare);
      });
    }
    case "sumMight": {
      let total = 0;
      for (const id of objectsMatching(state, condition.filter, ctx)) {
        const instance = instanceOf(state, id);
        if (!instance) continue;
        const def = defOf(ctx, instance);
        if (!isUnitLike(state, def, id)) continue;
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
    case "united":
      return state.showdown?.united?.includes(seatOf(ctx, condition.whose)) === true;
    case "combat":
      return state.showdown?.combat !== null && state.showdown?.combat !== undefined;
    case "eventPlayerTurn": {
      if (ctx.eventPlayer === undefined) return false;
      return compare(state.turn.turnsStarted[ctx.eventPlayer] ?? 0, condition.compare);
    }
    case "turnsStarted":
      return compare(state.turn.turnsStarted[seatOf(ctx, condition.whose)] ?? 0, condition.compare);
    case "eventSourceType":
      return ctx.eventSourceType !== undefined && ctx.eventSourceType === condition.sourceType;
    case "eventBy":
      return ctx.eventBy !== undefined && ctx.eventBy === seatOf(ctx, condition.whose);
    case "eventAmount":
      return ctx.eventAmount !== undefined && compare(ctx.eventAmount, condition.compare);
    case "eventChooses":
      return ctx.eventChooses !== undefined && ctx.eventChooses === condition.value;
    case "eventPlayerIs":
      return ctx.eventPlayer !== undefined && ctx.eventPlayer === seatOf(ctx, condition.player);
    case "boundMightBelowSource": {
      const value = bound(ctx, condition);
      if (typeof value === "number" || typeof value === "string") {
        throw new InternalEngineError(`"${condition.bound}" is not a set of objects`);
      }
      if (ctx.source === null || value.length === 0) return false;
      return mightOfObject(state, ctx, value[0]!) < mightOfObject(state, ctx, ctx.source);
    }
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
    case "attributeCompare": {
      const value = (operand: AttributeOperand): number =>
        typeof operand === "number"
          ? operand
          : evaluateAmount(state, attributeAmount(operand), ctx);
      return compare(value(condition.left), {
        op: condition.op,
        value: value(condition.right),
      });
    }
    case "bound":
    case "dealtLethal": {
      // `dealtLethal` is a binding of the units a Deal dealt lethal damage to (#148).
      const value = bound(ctx, condition);
      if (typeof value === "number") return value !== 0;
      return typeof value === "string" || value.length > 0;
    }
    case "handSize": {
      const drawn = condition.excludingEvent === true ? (ctx.eventCardCount ?? 0) : 0;
      return compare(
        state.players[seatOf(ctx, condition.whose)].hand.length - drawn,
        condition.compare,
      );
    }
    case "points":
      return compare(state.players[seatOf(ctx, condition.whose)].points, condition.compare);
    case "runeDeckEmpty":
      return state.players[seatOf(ctx, condition.whose)].runeDeck.length === 0;
    case "withinVictoryScore": {
      const score = state.players[seatOf(ctx, condition.whose)].points;
      const needed = victoryScoreOf(state, ctx.defs, ctx.rules.effectProviders);
      return Math.abs(score - needed) <= condition.distance;
    }
    case "paidAdditional": {
      const paid = ctx.paidAdditional ?? [];
      return condition.id === undefined ? paid.length > 0 : paid.includes(condition.id);
    }
    case "sourceEmpowered":
      return ctx.source !== null && state.cards[ctx.source]?.empowered === true;
    case "empowerTimes": {
      const target =
        condition.of === undefined || condition.of === "self"
          ? ctx.source
          : refObjectId(ctx, condition.of);
      return compare(empowerTimesOf(state, target), condition.compare);
    }
    case "boundEmpowered": {
      const value = bound(ctx, condition);
      if (typeof value === "number" || typeof value === "string") {
        throw new InternalEngineError(`"${condition.bound}" is not a set of objects`);
      }
      return value.some((id) => state.cards[id]?.empowered === true);
    }
    case "attachedThisTurn": {
      const gear = ctx.linkSource === undefined ? null : state.cards[ctx.linkSource];
      return gear?.attachedTo === ctx.source && gear?.attachedTurn === state.turn.number;
    }
    case "sourceBuffed":
      return ctx.source !== null && (state.cards[ctx.source]?.counters?.buff ?? 0) > 0;
    case "boundBuffed": {
      const value = bound(ctx, condition);
      if (typeof value === "number" || typeof value === "string") {
        throw new InternalEngineError(`"${condition.bound}" is not a set of objects`);
      }
      return value.some((id) => (state.cards[id]?.counters?.buff ?? 0) > 0);
    }
    case "hasBeenDealtDamageThisTurn": {
      const target =
        condition.of === undefined || condition.of === "self"
          ? ctx.source
          : refObjectId(ctx, condition.of);
      return target !== null && (state.turnCounters.damageReceivedByUnit[target] ?? 0) > 0;
    }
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
    case "controlSourceBattlefield": {
      if (ctx.source === null) return false;
      const at = hereOf(state, ctx);
      if (at?.kind !== "battlefield") return false;
      const battlefield = state.battlefields.find((candidate) => candidate.card === at.id);
      return battlefield?.controller === seatOf(ctx, condition.whose);
    }
    case "playedToBattlefieldThisTurn": {
      const seat = seatOf(ctx, condition.whose);
      return state.finalizedThisTurn[seat].some((id) => {
        if (id === null) return false;
        const card = state.cards[id];
        if (card === undefined) return false;
        const def = ctx.defs[card.defId];
        if (def === undefined || (def.type !== "unit" && def.type !== "gear")) return false;
        const where = locateCard(state, id);
        return where?.zone === "battlefield";
      });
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
    case "playedThisTurn": {
      const seat = seatOf(ctx, condition.whose);
      const plays = state.turnCounters.cardPlayed[seat];
      if (condition.tag !== undefined) {
        return compare(
          state.turnCounters.events[`playedTag:${condition.tag}`]?.[seat] ?? 0,
          condition.compare,
        );
      }
      let count: number;
      if (condition.type === "unit") {
        count =
          condition.token === true
            ? plays.tokenUnit
            : condition.token === false
              ? plays.nonTokenUnit
              : plays.unit;
      } else if (condition.type === "gear") {
        count =
          condition.token === true
            ? plays.tokenGear
            : condition.token === false
              ? plays.nonTokenGear
              : plays.gear;
      } else if (condition.type === "spell") {
        count = condition.token === true ? 0 : plays.spell;
      } else if (condition.token === true) {
        count = plays.token;
      } else if (condition.token === false) {
        count = plays.total - plays.token;
      } else {
        count = plays.total;
      }
      return compare(count, condition.compare);
    }
    case "chosenCount": {
      const seat = seatOf(ctx, condition.whose);
      const enemy = opponentOf(seat);
      const source = condition.source ?? "spellOrUnitAbility";
      const types =
        condition.target?.type === undefined
          ? null
          : Array.isArray(condition.target.type)
            ? condition.target.type
            : [condition.target.type];
      const controllerFilter = condition.target?.controller;
      let count = 0;
      for (const record of state.turnCounters.targeted[seat]) {
        const isSpell = record.sourceType === "spell";
        const isUnitAbility = record.sourceType === "ability" && record.sourceCardType === "unit";
        if (source === "spell" && !isSpell) continue;
        if (source === "unitAbility" && !isUnitAbility) continue;
        if (source === "spellOrUnitAbility" && !isSpell && !isUnitAbility) continue;
        if (types !== null && (record.type === null || !types.includes(record.type))) continue;
        if (controllerFilter === "friendly" && record.controller !== seat) continue;
        if (controllerFilter === "enemy" && record.controller !== enemy) continue;
        count += 1;
      }
      return compare(count, condition.compare);
    }
    case "spentAtLeast": {
      const seat = seatOf(ctx, condition.whose);
      const resource = condition.resource ?? "energy";
      const onSpell = condition.on === "spell";
      const count =
        resource === "energy"
          ? onSpell
            ? state.turnCounters.energySpentOnSpells[seat]
            : state.turnCounters.energySpent[seat]
          : onSpell
            ? state.turnCounters.powerSpentOnSpells[seat]
            : state.turnCounters.powerSpent[seat];
      return compare(count, condition.compare);
    }
    case "firstTime": {
      const seat = seatOf(ctx, condition.whose);
      if (condition.perTurn === "yourTurn" && state.turn.turnPlayer !== seat) return false;
      return turnCounterValue(state.turnCounters, condition.event, seat) === 1;
    }
    case "turnCounter": {
      const seat = seatOf(ctx, condition.whose);
      if (condition.perTurn === "yourTurn" && state.turn.turnPlayer !== seat) return false;
      return compare(
        turnCounterValue(state.turnCounters, condition.event, seat),
        condition.compare,
      );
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
  if ("live" in amount) return evaluateAmount(state, amount.live, ctx);
  if (ctx.snapshots !== undefined) {
    const key = snapshotKey(amount, ctx);
    if (Object.hasOwn(ctx.snapshots, key)) return ctx.snapshots[key]!;
  }
  if ("countOf" in amount) return objectsMatching(state, amount.countOf, ctx).length;
  if ("highestMightOf" in amount) {
    let highest = 0;
    for (const id of objectsMatching(state, amount.highestMightOf, ctx)) {
      const instance = instanceOf(state, id);
      if (!instance) continue;
      const def = defOf(ctx, instance);
      if (!isUnitLike(state, def, id)) continue;
      const might = mightOf(state, ctx, id, def, locateCard(state, id));
      if (might > highest) highest = might;
    }
    return highest;
  }
  if ("playedThisTurn" in amount) {
    const seat = amount.playedThisTurn === "you" ? ctx.controller : opponentOf(ctx.controller);
    return state.finalizedThisTurn[seat].length;
  }
  if ("mightOf" in amount) {
    const id = refObjectId(ctx, amount.mightOf);
    return id === null ? 0 : mightOfObject(state, ctx, id);
  }
  if ("costOf" in amount) {
    const id = refObjectId(ctx, amount.costOf);
    if (id === null) return 0;
    const cost = costOfCard(id, state, ctx.defs);
    return amount.part === "power" ? cost.power.length : cost.energy;
  }
  if ("damageOn" in amount) {
    const id = refObjectId(ctx, amount.damageOn);
    return id === null ? 0 : (state.cards[id]?.damage ?? 0);
  }
  if ("assaultOf" in amount) {
    const id = refObjectId(ctx, amount.assaultOf);
    if (id === null || !Object.hasOwn(state.cards, id)) return 0;
    return keywordValue(state, ctx.defs, id, "assault", ctx.rules.effectProviders);
  }
  if ("shieldOf" in amount) {
    const id = refObjectId(ctx, amount.shieldOf);
    if (id === null || !Object.hasOwn(state.cards, id)) return 0;
    return keywordValue(state, ctx.defs, id, "shield", ctx.rules.effectProviders);
  }
  if ("negate" in amount) {
    return -evaluateAmount(state, amount.negate, ctx);
  }
  if ("countersOn" in amount) {
    const id = refObjectId(ctx, amount.countersOn);
    if (id === null) return 0;
    const counters = state.cards[id]?.counters ?? {};
    if (amount.counter !== undefined) return counters[amount.counter] ?? 0;
    return Object.values(counters).reduce((sum, count) => sum + count, 0);
  }
  if ("points" in amount) {
    const seat = amount.points === "you" ? ctx.controller : opponentOf(ctx.controller);
    return state.players[seat].points;
  }
  if ("turnCount" in amount) {
    const seat = amount.turnCount.whose === "you" ? ctx.controller : opponentOf(ctx.controller);
    return turnCounterValue(state.turnCounters, amount.turnCount.event, seat);
  }
  if ("heldPointsThisTurn" in amount) {
    const seat = amount.heldPointsThisTurn === "you" ? ctx.controller : opponentOf(ctx.controller);
    return state.turnCounters.heldPoints[seat];
  }
  if ("dealtDamageThisTurn" in amount) {
    const id = refObjectId(ctx, amount.dealtDamageThisTurn);
    if (id === null) return 0;
    return state.turnCounters.damageDealtBySource[id] ?? 0;
  }
  if ("attachmentMightOf" in amount) {
    const id = refObjectId(ctx, amount.attachmentMightOf);
    if (id === null) return 0;
    const card = instanceOf(state, id);
    if (card === undefined) return 0;
    let total = 0;
    for (const attachmentId of card.attachments ?? []) {
      const attachment = instanceOf(state, attachmentId);
      if (attachment === undefined || attachment.attachedTo !== id) continue;
      const def = defOf(ctx, attachment);
      total += def.mightBonus ?? 0;
    }
    return total;
  }
  if ("countOfSeats" in amount) {
    const value = bound(ctx, amount.countOfSeats);
    if (typeof value === "number" || typeof value === "string") {
      throw new InternalEngineError(`"${amount.countOfSeats.bound}" is not a set of seats`);
    }
    if (amount.whose === undefined) return value.length;
    const seat = amount.whose === "you" ? ctx.controller : opponentOf(ctx.controller);
    return value.filter((entry) => String(entry) === seat).length;
  }
  if ("tagsAmong" in amount) {
    const filter = amount.of ?? { type: "unit", controller: "friendly" };
    const tags = new Set<string>();
    for (const id of objectsMatching(state, filter, ctx)) {
      const instance = instanceOf(state, id);
      if (!instance) continue;
      const def = defOf(ctx, instance);
      for (const tag of def.tags) if (amount.tagsAmong.includes(tag)) tags.add(tag);
    }
    return tags.size;
  }
  if ("multiply" in amount) {
    return amount.multiply.factor * evaluateAmount(state, amount.multiply.amount, ctx);
  }
  if ("empowerTimesOf" in amount) {
    const id = refObjectId(ctx, amount.empowerTimesOf);
    return empowerTimesOf(state, id);
  }
  if ("excessDamage" in amount) {
    if (ctx.excessDamage !== undefined) return ctx.excessDamage;
    const seat = ctx.controller;
    const fromEvent = ctx.eventExcessDamage?.[seat];
    if (fromEvent !== undefined) return fromEvent;
    const ongoing =
      ctx.eventBattlefield !== undefined && state.showdown?.battlefield === ctx.eventBattlefield
        ? state.showdown.combat
        : null;
    if (ongoing !== null) return ongoing.excessDamage?.[seat] ?? 0;
    const last =
      ctx.eventBattlefield !== undefined && state.lastCombat?.battlefield === ctx.eventBattlefield
        ? state.lastCombat
        : undefined;
    return last?.excessDamage[seat] ?? 0;
  }
  const value = bound(ctx, amount);
  if (typeof value === "string") {
    throw new InternalEngineError(`"${amount.bound}" is a player, not an amount`);
  }
  return typeof value === "number" ? value : value.length;
}

/**
 * Resolve a script `EffectOp` into the concrete op a `ContinuousEffect` stores:
 * dynamic `modifyMight`/`setBaseMight` expressions are read now (the snapshot
 * value when the effect runs inside a resolution), while printed passives keep
 * calling this on every read so they follow the board.
 */
export function resolveEffectOp(
  state: GameState,
  op: EffectOp,
  ctx: EvalContext,
): ResolvedEffectOp {
  if (op.kind === "setBaseMight") {
    const value = typeof op.value === "number" ? op.value : evaluateAmount(state, op.value, ctx);
    if (!Number.isInteger(value) || value < 0) {
      throw new InternalEngineError(`setBaseMight needs a non-negative whole number, not ${value}`);
    }
    return { ...op, value };
  }
  if (op.kind === "modifyMight") {
    const amount =
      typeof op.amount === "number" ? op.amount : evaluateAmount(state, op.amount, ctx);
    if (!Number.isInteger(amount)) {
      throw new InternalEngineError(`modifyMight needs a whole number, not ${amount}`);
    }
    return { ...op, amount };
  }
  if (op.kind === "grantKeyword") {
    const value = op.keyword.value;
    if (value !== undefined && typeof value === "object" && isDynamicAmount(value)) {
      const amount = evaluateAmount(state, value, ctx);
      if (!Number.isInteger(amount) || amount < 0) {
        throw new InternalEngineError(
          `grantKeyword needs a non-negative whole number, not ${amount}`,
        );
      }
      return { ...op, keyword: { ...op.keyword, value: amount } };
    }
  }
  return op;
}
