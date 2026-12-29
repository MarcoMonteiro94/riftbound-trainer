/**
 * Step 3 of playing a card or an ability: the Total Cost (356, 403), and the
 * costs paid outside the chain (204.4).
 *
 * `totalCost` walks 356.1–356.6 in order, one function per step:
 *
 * 1. base cost modifications (356.1): "for [Cost]" replaces the base
 *    (356.1.a), then "ignore" zeroes components (356.1.b);
 * 2. additional costs (356.2): the mandatory ones, the optional ones the
 *    player chose in step 2 (355.1.a) and Deflect (356.2.a.2, 809.1.c);
 * 3. increases (356.3);
 * 4. discounts (356.4): the ones of a component first (356.4.c), then the
 *    ones of the total (356.4.d), each with its own minimum (356.4.e);
 * 5. modifications of the total (356.5);
 * 6. nothing below 0 (356.6).
 *
 * The printed cost is never changed (206, 356.1.c): `totalCost` returns a new
 * cost, with the modifiers it applied and where they came from, so the UI can
 * explain the price.
 *
 * "In any order" (356.1, 356.2, 356.4.c.1, 356.4.d.1, 356.5): the engine
 * applies a step's modifiers in timestamp order (482), except where the order
 * changes the result: a "for [Cost]" is applied before an "ignore", and the
 * discounts with a minimum are ordered to give the lowest cost, as the player
 * would choose.
 *
 * A modifier applies to its source card or controller by target. Unscoped
 * modifiers change the cost to play a card. An Equip modifier applies when
 * activating Equip or when calculating its cost for Weaponmaster.
 */

import type { Draft } from "immer";
import { markCleanup } from "./cleanup";
import { killUnits, isOnBoard } from "./damage";
import { InternalEngineError } from "./errors";
import type { CostDiscount, CostModifierFields, PoolCostExpr } from "./dsl/effect-ops";
import type { CostExpr } from "./dsl/cost";
import type { FixedAmount } from "./dsl/amount";
import { evaluateAmount, matchesFilter, type EvalContext } from "./dsl/evaluate";
import type { CostPayer, ExecutorFrame, StepEnv } from "./dsl/interpreter";
import { locateCard, moveCard } from "./zones";
import { activeEffects, EFFECT_PROVIDERS } from "./dsl/passives";
import { COST_EFFECTS } from "./effect-filters";
import type { EngineRules } from "./chain";
import type { ChooseHook, CostHook } from "./finalize";
import { keywordValue } from "./keywords";
import { mightForReference, type EffectProvider } from "./layers";
import { keywordCostEffects } from "./optional-keywords";
import { additionalCostEffects } from "./additional-costs";
import {
  chainItemId,
  type CardDefinitionMap,
  type CardInstanceId,
  type ChainItem,
  type ContinuousEffect,
  type Cost,
  type GameEvent,
  type GameState,
  type PowerSymbol,
  type Seat,
} from "./types";

/* ---------------------------------------------------------------- */
/*  Types                                                           */
/* ---------------------------------------------------------------- */

/** What the player chose in step 2 that step 3 reads (355.1.a). */
export interface CostChoices {
  /** The cost before modifiers: the printed one (356.1), or the chosen Base Cost (204.1.b). */
  readonly baseCost: Cost;
  /** The effects (`ContinuousEffect.id`) whose optional additional cost the player pays (356.2.b). */
  readonly optionalPaid?: readonly string[];
}

/** What `totalCost` reads besides the state. */
export interface CostContext {
  readonly defs: CardDefinitionMap;
  /** For the keywords of the targets (Deflect); default `EFFECT_PROVIDERS`. */
  readonly providers?: readonly EffectProvider[];
  /** Weaponmaster calculates Equip as if it chose this Unit, without targeting it. */
  readonly equipTarget?: CardInstanceId;
  /** Pricing before the play chooses targets (`legalIntents`): read "choose me" as possible. */
  readonly assumeChoosesSource?: boolean;
  /**
   * Objects the play could choose as targets now, when pricing before the
   * choice (356.4): a "spell that chooses me / a matching target" modifier
   * reads these instead of the chosen targets.
   */
  readonly possibleTargets?: readonly CardInstanceId[];
}

/**
 * The cost changes of one card played by an effect (`playCardFrom`): they apply
 * only to that play, not through a continuous effect, so they never persist
 * past the card's time on the chain.
 */
export interface PlayCostOverride {
  readonly replaceBase?: PoolCostExpr;
  readonly ignore?: { readonly energy?: true; readonly power?: true; readonly all?: true };
  readonly discount?: {
    readonly component?: "energy" | "power";
    readonly amount: number;
    readonly min?: number;
  };
  readonly increase?: PoolCostExpr;
  readonly energy?: number;
  readonly power?: readonly PowerSymbol[];
  readonly setTotal?: PoolCostExpr;
}

export type CostModifierKind =
  "replaceBase" | "ignore" | "additional" | "deflect" | "increase" | "discount" | "setTotal";

/** One modifier `totalCost` applied, in order. */
export interface CostModifier {
  readonly kind: CostModifierKind;
  /** The rule of 356 (or 809) it was applied under. */
  readonly rule: string;
  /** The object whose effect or keyword (Deflect: the target) it comes from. */
  readonly source: CardInstanceId | null;
  /** The continuous effect, when it comes from one. */
  readonly effectId?: string;
  readonly before: Cost;
  readonly after: Cost;
}

/** The total cost, with the modifiers that made it (a modifier that changed nothing is left out). */
export interface TotalCost extends Cost {
  readonly modifiers: readonly CostModifier[];
}

type CostEffect = ContinuousEffect & {
  readonly op: { readonly kind: "modifyCost" } & CostModifierFields;
};

/** The cost being worked out, and the modifiers applied so far. */
interface Work {
  cost: Cost;
  readonly modifiers: CostModifier[];
}

/* ---------------------------------------------------------------- */
/*  Helpers                                                         */
/* ---------------------------------------------------------------- */

function poolCostOf(expr: PoolCostExpr): Cost {
  return { energy: expr.energy ?? 0, power: [...(expr.power ?? [])] };
}

function sameCost(a: Cost, b: Cost): boolean {
  return a.energy === b.energy && a.power.join() === b.power.join();
}

function plus(a: Cost, b: Cost): Cost {
  return { energy: a.energy + b.energy, power: [...a.power, ...b.power] };
}

/** Records `after` as the cost, with the modifier that made it (unless it changed nothing). */
function apply(
  work: Work,
  after: Cost,
  kind: CostModifierKind,
  rule: string,
  source: CardInstanceId | null,
  effectId?: string,
): void {
  if (sameCost(work.cost, after)) return;
  work.modifiers.push({
    kind,
    rule,
    source,
    ...(effectId === undefined ? {} : { effectId }),
    before: work.cost,
    after,
  });
  work.cost = after;
}

function byTimestamp(a: ContinuousEffect, b: ContinuousEffect): number {
  return a.timestamp - b.timestamp || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** How hard a symbol is to pay: a domain's first, then [C], then [A] (`removePower`). */
function symbolRank(symbol: PowerSymbol): number {
  return symbol === "A" ? 2 : symbol === "C" ? 1 : 0;
}

/**
 * `power` with `count` symbols fewer: a discount of the Power takes the
 * hardest to pay first (a domain's, then [C], then [A]), the later one
 * first among equals: the reduction the player would choose.
 */
export function removePower(power: readonly PowerSymbol[], count: number): PowerSymbol[] {
  const order = power
    .map((symbol, index) => ({ symbol, index }))
    .sort((a, b) => symbolRank(a.symbol) - symbolRank(b.symbol) || b.index - a.index)
    .slice(0, Math.max(0, count))
    .map((entry) => entry.index);
  const removed = new Set(order);
  return power.filter((_, index) => !removed.has(index));
}

/** A discount with its dynamic amount and minimum already read from the state. */
interface ResolvedDiscount {
  readonly effect: CostEffect;
  readonly amount: number;
  readonly min?: number;
  readonly component?: "energy" | "power";
}

/** Evaluates a fixed/dynamic cost amount with the effect's controller as "you". */
function costAmountOf(
  state: GameState,
  effect: CostEffect,
  amount: FixedAmount,
  context: CostContext,
): number {
  if (typeof amount === "number") return amount;
  const sourceController = state.cards[effect.sourceId]?.controller;
  const targetController =
    effect.target === "p1" || effect.target === "p2"
      ? (effect.target as Seat)
      : state.cards[effect.target]?.controller;
  const controller = sourceController ?? targetController ?? "p1";
  const ctx: EvalContext = {
    defs: context.defs,
    rules: { effectProviders: context.providers ?? EFFECT_PROVIDERS },
    source: effect.sourceId,
    controller,
    bindings: {},
  };
  const value = evaluateAmount(state, amount, ctx);
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.floor(value));
}

/** What a discount leaves of `value`: never below its minimum, never more than before (356.4.e). */
function discounted(value: number, discount: ResolvedDiscount): number {
  return Math.min(value, Math.max(discount.min ?? 0, value - discount.amount));
}

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]];
  return items.flatMap((item, index) =>
    permutations([...items.slice(0, index), ...items.slice(index + 1)]).map((rest) => [
      item,
      ...rest,
    ]),
  );
}

/**
 * The order to apply `discounts` (of one quantity) to `value` in: the ones
 * with a minimum first, in the order that leaves the least (356.4.e: the
 * player chooses), then the others in timestamp order (they commute).
 */
function bestOrder(value: number, discounts: readonly ResolvedDiscount[]): ResolvedDiscount[] {
  const limited = discounts.filter((discount) => discount.min !== undefined);
  const free = discounts.filter((discount) => discount.min === undefined);
  const run = (order: readonly ResolvedDiscount[]) =>
    order.reduce((left, discount) => discounted(left, discount), value);
  // Highest minimum first is a good order; with few discounts, every order is tried.
  let best = [...limited].sort((a, b) => b.min! - a.min!);
  if (limited.length <= 6) {
    for (const order of permutations(limited)) {
      if (run([...order, ...free]) < run([...best, ...free])) best = order;
    }
  }
  return [...best, ...free];
}

/** The shorthand `energy` < 0 of `modifyCost`, as a discount of the total. */
function discountOf(op: CostModifierFields): CostDiscount | undefined {
  if (op.discount) return op.discount;
  if (op.energy !== undefined && op.energy < 0) return { amount: -op.energy };
  return undefined;
}

/** The key of a step-2 choice of the component an "either" discount reduces. */
export function costComponentKey(effectId: string): string {
  return `cost:component:${effectId}`;
}

/** Whether the play is a spell or an ability, as `sourceType` reads it. */
function sourceTypeOf(
  item: ChainItem,
  state: GameState,
  defs: CardDefinitionMap,
): "spell" | "ability" | null {
  if (item.kind === "ability") return "ability";
  const defId = item.sourceId === undefined ? undefined : state.cards[item.sourceId]?.defId;
  const def = defId === undefined ? undefined : defs[defId];
  return def?.type === "spell" ? "spell" : null;
}

/** Whether a `modifyCost` op's "choose me" / "choose a matching target" condition matches `item` now. */
function choosesSourceMatches(
  item: ChainItem,
  sourceId: CardInstanceId | null,
  op: CostModifierFields,
  state: GameState,
  defs: CardDefinitionMap,
  assume: boolean,
  providers: readonly EffectProvider[],
  possibleTargets?: readonly CardInstanceId[],
): boolean {
  const { choosesSource, choosesTarget, sourceType } = op;
  if (sourceType !== undefined && sourceTypeOf(item, state, defs) !== sourceType) return false;
  if (choosesSource !== true && choosesTarget === undefined) return true;
  if (assume) return true;
  const chosen = item.frame?.targets;
  const targets = chosen !== undefined ? Object.values(chosen).flat() : possibleTargets;
  if (targets === undefined) return false;
  if (choosesSource === true) {
    if (sourceId === null || !targets.includes(sourceId)) return false;
  }
  if (choosesTarget !== undefined) {
    if (sourceId === null) return false;
    const ctx: EvalContext = {
      defs,
      rules: { effectProviders: providers },
      source: sourceId,
      controller: item.controller,
      bindings: {},
    };
    if (
      !targets.some((target) => matchesFilter(state, target, choosesTarget, ctx, { anyZone: true }))
    ) {
      return false;
    }
  }
  return true;
}

/* ---------------------------------------------------------------- */
/*  The steps of 356                                                */
/* ---------------------------------------------------------------- */

/** 356.1: "for [Cost]" (356.1.a), then "ignore" (356.1.b). */
export function applyBaseModifications(work: Work, effects: readonly CostEffect[]): void {
  for (const effect of effects) {
    const { replaceBase } = effect.op;
    if (replaceBase === undefined) continue;
    apply(work, poolCostOf(replaceBase), "replaceBase", "356.1.a", effect.sourceId, effect.id);
  }
  for (const effect of effects) {
    const { ignore } = effect.op;
    if (ignore === undefined) continue;
    const energy = ignore.all || ignore.energy;
    const power = ignore.all || ignore.power;
    const after = { energy: energy ? 0 : work.cost.energy, power: power ? [] : work.cost.power };
    const rule = ignore.all || (energy && power) ? "356.1.b.1" : "356.1.b.2";
    apply(work, after, "ignore", rule, effect.sourceId, effect.id);
  }
}

/** 356.2: the mandatory additional costs, the optional ones chosen (356.2.b) and Deflect (809.1.c). */
export function applyAdditionalCosts(
  work: Work,
  effects: readonly CostEffect[],
  optionalPaid: readonly string[],
  deflect: readonly { readonly target: CardInstanceId; readonly value: number }[],
): void {
  for (const effect of effects) {
    const { additional } = effect.op;
    if (additional === undefined) continue;
    if (additional.optional && !optionalPaid.includes(effect.id)) continue;
    const rule = additional.optional ? "356.2.b" : "356.2.a.1";
    const cost = additional.cost;
    const pool: PoolCostExpr = {
      ...(cost.energy === undefined ? {} : { energy: cost.energy }),
      ...(cost.power === undefined ? {} : { power: cost.power }),
    };
    apply(work, plus(work.cost, poolCostOf(pool)), "additional", rule, effect.sourceId, effect.id);
    if (additional.optional && optionalPaid.includes(effect.id) && additional.discount?.energy) {
      apply(
        work,
        { ...work.cost, energy: Math.max(0, work.cost.energy - additional.discount.energy) },
        "discount",
        "356.4",
        effect.sourceId,
        effect.id,
      );
    }
  }
  for (const { target, value } of deflect) {
    // 809.1.c.1: Power of any domain.
    const extra: Cost = { energy: 0, power: Array<PowerSymbol>(value).fill("A") };
    apply(work, plus(work.cost, extra), "deflect", "809.1.c", target);
  }
}

/** 356.3: the increases (`increase`, and the shorthand `energy` > 0 and `power`). */
export function applyIncreases(work: Work, effects: readonly CostEffect[]): void {
  for (const effect of effects) {
    const { increase, energy, power } = effect.op;
    const extra = plus(increase ? poolCostOf(increase) : { energy: 0, power: [] }, {
      energy: energy !== undefined && energy > 0 ? energy : 0,
      power: [...(power ?? [])],
    });
    apply(work, plus(work.cost, extra), "increase", "356.3", effect.sourceId, effect.id);
  }
}

/** The component stored for `key` in `payload.costComponents`, when chosen. */
function storedComponentOf(item: ChainItem, key: string): "energy" | "power" | undefined {
  const raw = item.payload.costComponents;
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const chosen = (raw as Record<string, unknown>)[key];
  return chosen === "energy" || chosen === "power" ? chosen : undefined;
}

/**
 * The component an "either" discount reduces: the one the play's controller
 * chose in step 2 (`payload.costComponents`), or, when pricing before the
 * choice (prospective costs), Power if the cost has Power and Energy
 * otherwise.
 */
function chosenComponentOf(item: ChainItem, key: string, cost: Cost): "energy" | "power" {
  return storedComponentOf(item, key) ?? (cost.power.length > 0 ? "power" : "energy");
}

/** The key of an optional-additional discount's component choice for one additional cost. */
export function optionalAdditionalComponentKey(
  additionalEffectId: string,
  modifierId: string,
): string {
  return `optionalAdditional:${additionalEffectId}:${modifierId}`;
}

/** 356.4: the discounts of a component (356.4.c), then the ones of the total (356.4.d). */
export function applyDiscounts(
  state: GameState,
  work: Work,
  effects: readonly CostEffect[],
  context: CostContext,
  item: ChainItem,
  componentKeyOf?: (effect: CostEffect) => string,
): void {
  const discounts = effects.filter((effect) => discountOf(effect.op) !== undefined);
  // The shorthand becomes a plain discount, so the resolver reads `op.discount`.
  const normal = discounts.map((effect): CostEffect => ({
    ...effect,
    op: { ...effect.op, discount: discountOf(effect.op)! },
  }));
  const resolved = normal.map((effect): ResolvedDiscount => {
    const discount = effect.op.discount!;
    const min =
      discount.min === undefined ? undefined : costAmountOf(state, effect, discount.min, context);
    const component =
      discount.component === "either"
        ? chosenComponentOf(
            item,
            componentKeyOf === undefined ? effect.id : componentKeyOf(effect),
            work.cost,
          )
        : discount.component;
    return {
      effect,
      amount: costAmountOf(state, effect, discount.amount, context),
      ...(min === undefined ? {} : { min }),
      ...(component === undefined ? {} : { component }),
    };
  });
  const component = resolved.filter((discount) => discount.component !== undefined);
  const total = resolved.filter((discount) => discount.component === undefined);
  for (const [group, rule] of [
    [component, "356.4.c"],
    [total, "356.4.d"],
  ] as const) {
    const power = group.filter((discount) => discount.component === "power");
    const energy = group.filter((discount) => discount.component !== "power");
    for (const discount of bestOrder(work.cost.energy, energy)) {
      const after = { ...work.cost, energy: discounted(work.cost.energy, discount) };
      apply(work, after, "discount", rule, discount.effect.sourceId, discount.effect.id);
    }
    for (const discount of bestOrder(work.cost.power.length, power)) {
      const left = discounted(work.cost.power.length, discount);
      const after = {
        ...work.cost,
        power: removePower(work.cost.power, work.cost.power.length - left),
      };
      apply(work, after, "discount", rule, discount.effect.sourceId, discount.effect.id);
    }
  }
}

/** 356.5: the modifications of the total ("ignoring any and all costs": `setTotal: {}`). */
export function applyTotalModifications(work: Work, effects: readonly CostEffect[]): void {
  for (const effect of effects) {
    const { setTotal } = effect.op;
    if (setTotal === undefined) continue;
    apply(work, poolCostOf(setTotal), "setTotal", "356.5", effect.sourceId, effect.id);
  }
}

/* ---------------------------------------------------------------- */
/*  Total cost                                                      */
/* ---------------------------------------------------------------- */

/**
 * 809.1.c: for each time a spell or ability chooses a target with Deflect
 * that an opponent of its controller controls, its Deflect value (809.2:
 * summed). A target chosen twice counts twice.
 */
export function deflectCosts(
  state: GameState,
  item: ChainItem,
  { defs, providers = EFFECT_PROVIDERS }: CostContext,
): { target: CardInstanceId; value: number }[] {
  if (!targetsLikeASpell(state, item, defs)) return [];
  const result: { target: CardInstanceId; value: number }[] = [];
  for (const chosen of Object.values(item.frame?.targets ?? {})) {
    for (const target of chosen) {
      const card = Object.hasOwn(state.cards, target) ? state.cards[target] : undefined;
      if (card === undefined || card.controller === item.controller) continue;
      const value = keywordValue(state, defs, target, "deflect", providers);
      if (value > 0) result.push({ target, value });
    }
  }
  return result;
}

/**
 * 809.1.c: the Power the Deflect of `item`'s targets adds to it, 0 when an
 * effect ignores it. For triggered abilities, which have no total cost of their
 * own to price (404.1.b).
 */
export function deflectPowerOf(
  state: GameState,
  item: ChainItem,
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[] = EFFECT_PROVIDERS,
): number {
  const chosen = deflectCosts(state, item, { defs, providers });
  if (chosen.length === 0) return 0;
  const ignored = costEffectsFor(
    item,
    costPoolFor(state, item, defs, providers),
    state,
    defs,
    providers,
  ).some((effect) => effect.op.kind === "modifyCost" && effect.op.ignoreDeflect === true);
  return ignored ? 0 : chosen.reduce((sum, { value }) => sum + value, 0);
}

/** 809.1.c: Deflect taxes spells and abilities, not units or gear. */
function targetsLikeASpell(state: GameState, item: ChainItem, defs: CardDefinitionMap): boolean {
  if (item.kind === "ability") return true;
  const defId = item.sourceId === undefined ? undefined : state.cards[item.sourceId]?.defId;
  return defId !== undefined && Object.hasOwn(defs, defId) && defs[defId]!.type === "spell";
}

/**
 * Whether a "first friendly card of this kind played each turn" modifier
 * applies to `item` now: the card being played matches its filter and the
 * player has not finalized another matching card this turn (812.1.c history).
 */
function firstPlayedThisTurnMatches(
  state: GameState,
  item: ChainItem,
  sourceId: CardInstanceId,
  filter: CostModifierFields["firstPlayedThisTurn"],
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[],
): boolean {
  if (filter === undefined) return true;
  if (item.sourceId === undefined) return false;
  const ctx: EvalContext = {
    defs,
    rules: { effectProviders: providers },
    source: sourceId,
    controller: item.controller,
    bindings: {},
  };
  if (!matchesFilter(state, item.sourceId, filter, ctx, { anyZone: true })) return false;
  if (item.kind === "card") {
    const finalized = state.finalizedThisTurn[item.controller];
    for (let index = 0; index < finalized.length; index += 1) {
      const id = finalized[index] ?? state.hiddenFinalizedCards?.[item.controller]?.[index] ?? null;
      if (id === null || !Object.hasOwn(state.cards, id)) continue;
      if (matchesFilter(state, id, filter, ctx, { anyZone: true })) return false;
    }
    return true;
  }
  if (item.kind !== "ability" || item.origin === "triggered") return false;
  const history = state.activatedAbilitiesThisTurn[item.controller] ?? [];
  for (const record of history) {
    // A source that went to a hidden zone is no longer named (128.3–128.5):
    // it may have been a matching card, so conservatively it already counts.
    if (record.sourceId === null) return false;
    if (!Object.hasOwn(state.cards, record.sourceId)) continue;
    if (matchesFilter(state, record.sourceId, filter, ctx, { anyZone: true })) return false;
  }
  return true;
}

/** The battlefield a card item is being played to, if any. */
function playedToBattlefield(item: ChainItem): CardInstanceId | undefined {
  if (item.kind !== "card") return undefined;
  const location = (item.payload as { readonly location?: unknown } | undefined)?.location;
  if (typeof location !== "object" || location === null) return undefined;
  const target = location as { readonly kind?: unknown; readonly id?: unknown };
  return target.kind === "battlefield" && typeof target.id === "string"
    ? (target.id as CardInstanceId)
    : undefined;
}

/** Whether `item` has no earlier matching card played to `field` (the source) this turn. */
function firstPlayedHereThisTurnMatches(
  state: GameState,
  item: ChainItem,
  field: CardInstanceId,
  filter: CostModifierFields["onlyCards"],
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[],
): boolean {
  if (item.kind !== "card" || item.sourceId === undefined) return false;
  const ctx: EvalContext = {
    defs,
    rules: { effectProviders: providers },
    source: field,
    controller: item.controller,
    bindings: {},
  };
  const finalized = state.finalizedThisTurn[item.controller];
  for (let index = 0; index < finalized.length; index += 1) {
    const id = finalized[index] ?? state.hiddenFinalizedCards?.[item.controller]?.[index] ?? null;
    if (id === null || !Object.hasOwn(state.cards, id)) continue;
    const where = locateCard(state, id);
    if (where?.zone !== "battlefield" || (where.slot !== "units" && where.slot !== "gear"))
      continue;
    if (state.battlefields[where.battlefield]?.card !== field) continue;
    if (filter !== undefined && !matchesFilter(state, id, filter, ctx, { anyZone: true })) {
      continue;
    }
    return false;
  }
  return true;
}

/**
 * The cost modifiers among `effects` that apply to `item`, in timestamp
 * order: a card item's own (`target` is the card) and its controller's
 * (`target` is the seat). Equip uses its own explicit modifiers.
 */
export function costEffectsFor(
  item: ChainItem,
  effects: readonly ContinuousEffect[],
  state?: GameState,
  defs?: CardDefinitionMap,
  providers: readonly EffectProvider[] = EFFECT_PROVIDERS,
  assumeChoosesSource = false,
  possibleTargets?: readonly CardInstanceId[],
): CostEffect[] {
  const scope =
    item.kind === "ability"
      ? item.abilityId?.startsWith("kw:equip:")
        ? "equip"
        : item.origin === "triggered"
          ? undefined
          : "activated"
      : undefined;
  if (item.kind !== "card" && scope === undefined) return [];
  const matchesScope = (effect: ContinuousEffect): boolean => {
    const filters = [
      effect.onlyCards,
      effect.op.kind === "modifyCost" ? effect.op.onlyCards : undefined,
    ].filter((filter): filter is NonNullable<typeof filter> => filter !== undefined);
    if (filters.length === 0) return true;
    if (state === undefined || defs === undefined || item.sourceId === undefined) return false;
    return filters.every((filter) =>
      matchesFilter(
        state,
        item.sourceId!,
        filter,
        {
          defs,
          rules: { effectProviders: providers },
          source: effect.sourceId,
          controller: item.controller,
          bindings: {},
        },
        { anyZone: true },
      ),
    );
  };
  return effects
    .filter((effect): effect is CostEffect => {
      if (effect.op.kind !== "modifyCost") return false;
      const appliesTo = effect.op.appliesTo;
      const inScope =
        item.kind === "card"
          ? appliesTo === undefined ||
            appliesTo === "any" ||
            appliesTo === "repeat" ||
            appliesTo === "optionalAdditional"
          : appliesTo === "any" || appliesTo === scope;
      const keyword = effect.op.abilityKeyword;
      if (
        !inScope ||
        (keyword !== undefined &&
          (item.kind !== "ability" ||
            item.abilityId === undefined ||
            !item.abilityId.startsWith(`kw:${keyword}:`))) ||
        (effect.target !== item.sourceId && effect.target !== item.controller) ||
        !matchesScope(effect)
      ) {
        return false;
      }
      if (effect.op.playedHere === true && playedToBattlefield(item) !== effect.sourceId) {
        return false;
      }
      if (
        effect.op.firstPlayedHereThisTurn === true &&
        (state === undefined ||
          defs === undefined ||
          playedToBattlefield(item) !== effect.sourceId ||
          state.turn.turnPlayer !== item.controller ||
          !firstPlayedHereThisTurnMatches(
            state,
            item,
            effect.sourceId,
            effect.op.onlyCards,
            defs,
            providers,
          ))
      ) {
        return false;
      }
      if (effect.op.onOwnTurn === true && state?.turn.turnPlayer !== item.controller) {
        return false;
      }
      if (
        effect.op.firstPlayedThisTurn !== undefined &&
        (state === undefined ||
          defs === undefined ||
          !firstPlayedThisTurnMatches(
            state,
            item,
            effect.sourceId,
            effect.op.firstPlayedThisTurn,
            defs,
            providers,
          ))
      ) {
        return false;
      }
      return (
        state === undefined ||
        defs === undefined ||
        choosesSourceMatches(
          item,
          effect.sourceId,
          effect.op,
          state,
          defs,
          assumeChoosesSource,
          providers,
          possibleTargets,
        )
      );
    })
    .sort(byTimestamp);
}

/** The one-play cost changes stored on a card item played by an effect. */
function playCostEffect(item: ChainItem): CostEffect[] {
  const raw = item.payload.playCost;
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return [];
  const sourceId = item.sourceId;
  if (sourceId === undefined) return [];
  const override = raw as PlayCostOverride;
  const op: CostEffect["op"] = {
    kind: "modifyCost",
    ...(override.replaceBase === undefined ? {} : { replaceBase: override.replaceBase }),
    ...(override.ignore === undefined ? {} : { ignore: override.ignore }),
    ...(override.discount === undefined ? {} : { discount: override.discount }),
    ...(override.increase === undefined ? {} : { increase: override.increase }),
    ...(override.energy === undefined ? {} : { energy: override.energy }),
    ...(override.power === undefined ? {} : { power: [...override.power] }),
    ...(override.setTotal === undefined ? {} : { setTotal: override.setTotal }),
  };
  return [
    {
      id: "playCost",
      timestamp: 0,
      sourceId,
      target: sourceId,
      layer: null,
      duration: "thisTurn",
      op,
    },
  ];
}

/**
 * 356: the total cost of `item` from `choices.baseCost`, through the cost
 * modifiers of `effects` (those that apply to it: `costEffectsFor`) and the
 * Deflect of its targets, step by step. Never below 0 (356.6).
 */
export function totalCost(
  state: GameState,
  item: ChainItem,
  choices: CostChoices,
  effects: readonly ContinuousEffect[],
  context: CostContext,
): TotalCost {
  const equipTarget = context.equipTarget ?? item.frame?.targets.unit?.[0];
  const mine = costEffectsFor(
    item,
    effects,
    state,
    context.defs,
    context.providers ?? EFFECT_PROVIDERS,
    context.assumeChoosesSource === true,
    context.possibleTargets,
  ).flatMap((effect): CostEffect[] => {
    if (!effect.op.discountByEquipTargetMight || !equipTarget) return [effect];
    const amount = mightForReference(state, context.defs, equipTarget, context.providers);
    if (amount === 0) return [effect];
    return [
      effect,
      {
        ...effect,
        id: `${effect.id}:might`,
        op: { kind: "modifyCost", discount: { component: "energy", amount } },
      },
    ];
  });
  mine.push(...playCostEffect(item));
  const repeatModifiers = mine.filter((effect) => effect.op.appliesTo === "repeat");
  const optionalAdditionalModifiers = mine.filter(
    (effect) => effect.op.appliesTo === "optionalAdditional",
  );
  const scopedAdditionalModifiers = [...repeatModifiers, ...optionalAdditionalModifiers].sort(
    byTimestamp,
  );
  const totalEffects =
    scopedAdditionalModifiers.length === 0
      ? mine
      : mine
          .filter(
            (effect) =>
              effect.op.appliesTo !== "repeat" && effect.op.appliesTo !== "optionalAdditional",
          )
          .map((effect) => {
            if (!effect.op.additional?.optional) return effect;
            const mods = effect.id.startsWith("kw:repeat:")
              ? scopedAdditionalModifiers
              : optionalAdditionalModifiers;
            if (mods.length === 0) return effect;
            // 356.4: modifiers scoped to optional additional costs reduce this
            // additional cost itself, not the card's base cost.
            const additionalWork: Work = {
              cost: poolCostOf(effect.op.additional.cost),
              modifiers: [],
            };
            applyBaseModifications(additionalWork, mods);
            applyIncreases(additionalWork, mods);
            applyDiscounts(state, additionalWork, mods, context, item, (modifier) =>
              modifier.op.appliesTo === "optionalAdditional"
                ? optionalAdditionalComponentKey(effect.id, modifier.id)
                : modifier.id,
            );
            applyTotalModifications(additionalWork, mods);
            return {
              ...effect,
              op: {
                ...effect.op,
                additional: {
                  ...effect.op.additional,
                  cost: {
                    energy: additionalWork.cost.energy,
                    power: [...additionalWork.cost.power],
                  },
                },
              },
            };
          });
  const work: Work = {
    cost: { energy: choices.baseCost.energy, power: [...choices.baseCost.power] },
    modifiers: [],
  };
  applyBaseModifications(work, totalEffects);
  if (item.payload.ignoreBase === true) {
    // 811.1.b: "ignoring its base cost" (356.1.b.1): the base cost goes, the additional costs stay (356.1.b.3).
    apply(work, { energy: 0, power: [] }, "ignore", "356.1.b.1", item.sourceId ?? null);
  }
  const ignoresDeflect = totalEffects.some((effect) => effect.op.ignoreDeflect === true);
  applyAdditionalCosts(
    work,
    totalEffects,
    choices.optionalPaid ?? [],
    ignoresDeflect ? [] : deflectCosts(state, item, context),
  );
  applyIncreases(work, totalEffects);
  applyDiscounts(state, work, totalEffects, context, item);
  applyTotalModifications(work, totalEffects);
  // 356.6.
  return {
    energy: Math.max(0, work.cost.energy),
    power: [...work.cost.power],
    modifiers: work.modifiers,
  };
}

/**
 * 403: the total cost `seat` would pay to activate `abilityId` of `sourceId`
 * now, from `baseCost` through the active cost modifiers (`totalCost`).
 * `legalIntents` prices its activation candidates with it.
 */
export function prospectiveAbilityCost(
  state: GameState,
  seat: Seat,
  sourceId: CardInstanceId,
  abilityId: string,
  baseCost: Cost,
  defs: CardDefinitionMap,
  rules: Pick<EngineRules, "effectProviders">,
): Cost {
  const item: ChainItem = {
    id: chainItemId("prospective"),
    kind: "ability",
    controller: seat,
    status: "pending",
    sourceId,
    abilityId,
    payload: { type: "playAbility" },
  };
  const total = totalCost(
    state,
    item,
    { baseCost },
    activeEffects(state, defs, rules.effectProviders, COST_EFFECTS),
    {
      defs,
      providers: rules.effectProviders,
    },
  );
  return { energy: total.energy, power: [...total.power] };
}

/**
 * The effects whose optional additional cost the player chose to pay in step
 * 2 (356.2.b): `item.payload.optionalCosts`, when the play recorded them.
 */
function optionalPaidOf(item: ChainItem): string[] {
  const chosen = item.payload.optionalCosts;
  return Array.isArray(chosen) ? chosen.filter((id): id is string => typeof id === "string") : [];
}

/** The cost effects of `item` now: passives, optional keywords and printed additional costs. */
function costPoolFor(
  state: GameState,
  item: ChainItem,
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[],
): ContinuousEffect[] {
  const effects = activeEffects(state, defs, providers, COST_EFFECTS);
  return [
    ...effects,
    ...keywordCostEffects(state, item, defs, providers, effects),
    ...additionalCostEffects(state, item, defs, providers),
  ];
}

/**
 * Step 2 (356.4.c): for each "cost [E] or [A] less" modifier that applies to
 * the play, its controller chooses which component it reduces. The answer is
 * kept in `payload.costComponents` for step 3 (`chosenComponentOf`).
 */
export const chooseCostComponents: ChooseHook = (draft, item, env) => {
  if (item.origin === "triggered") return;
  const state = draft as GameState;
  const providers = env.rules?.effectProviders ?? EFFECT_PROVIDERS;
  if (!env.choose) throw new InternalEngineError("chooseCostComponents needs a chooser");
  const effects = costEffectsFor(
    item as ChainItem,
    costPoolFor(state, item as ChainItem, env.defs, providers),
    state,
    env.defs,
    providers,
  ).filter(
    (effect) =>
      effect.op.kind === "modifyCost" &&
      effect.op.appliesTo !== "optionalAdditional" &&
      discountOf(effect.op)?.component === "either",
  );
  const chosen: Record<string, "energy" | "power"> = {};
  const previous = item.payload.costComponents;
  if (previous !== null && typeof previous === "object" && !Array.isArray(previous)) {
    for (const [id, component] of Object.entries(previous as Record<string, unknown>)) {
      if (component === "energy" || component === "power") chosen[id] = component;
    }
  }
  for (const effect of effects) {
    if (chosen[effect.id] !== undefined) continue;
    const earlierAwaits = env.hasAwaitingChoice?.() === true;
    const answer = env.choose(costComponentKey(effect.id), item.controller, {
      kind: "chooseCostComponent",
    });
    if (answer === undefined) {
      if (earlierAwaits) env.markPendingCostChoice?.();
      return;
    }
    if (answer !== "Energy" && answer !== "Power") {
      throw new InternalEngineError(`Unexpected cost component answer ${String(answer)}`);
    }
    chosen[effect.id] = answer === "Energy" ? "energy" : "power";
    item.payload = { ...item.payload, costComponents: { ...chosen } };
  }
};

/** Whether a cost modifier of `item` reads targets chosen in step 2 ("choose me"). */
export function costModifierDependsOnTargets(
  state: GameState,
  item: ChainItem,
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[] = EFFECT_PROVIDERS,
): boolean {
  return costEffectsFor(
    item,
    costPoolFor(state, item, defs, providers),
    state,
    defs,
    providers,
    true,
  ).some(
    (effect) =>
      effect.op.kind === "modifyCost" &&
      (effect.op.choosesSource === true || effect.op.choosesTarget !== undefined),
  );
}

/**
 * Whether the cost of playing `item` can change with its step-2 choices (the
 * chosen targets of a spell or ability): a "choose me"/"choose a matching
 * target" modifier (356) or the Deflect of a target (809.1.c). Used before
 * asking a choice so an unpayable play is rejected instead of asking a
 * question that every answer would reject.
 */
export function costMayDependOnTargets(
  state: GameState,
  item: ChainItem,
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[] = EFFECT_PROVIDERS,
): boolean {
  if (costModifierDependsOnTargets(state, item, defs, providers)) return true;
  const effects = activeEffects(state, defs, providers, COST_EFFECTS);
  const grantsDeflect = effects.some(
    (effect) => effect.op.kind === "grantKeyword" && effect.op.keyword.id === "deflect",
  );
  for (const id of Object.keys(state.cards) as CardInstanceId[]) {
    const card = state.cards[id];
    if (!card || card.controller === item.controller) continue;
    const def = Object.hasOwn(defs, card.defId) ? defs[card.defId] : undefined;
    if (!def) continue;
    const printed = def.keywords?.some((keyword) => keyword.id === "deflect") ?? false;
    if (!printed && !grantsDeflect) continue;
    if (keywordValue(state, defs, id, "deflect", providers, effects) > 0) return true;
  }
  return false;
}

/** Whether `item` has an "either" discount that will ask its component in step 2. */
export function hasCostComponentChoice(
  state: GameState,
  item: ChainItem,
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[] = EFFECT_PROVIDERS,
): boolean {
  if (item.origin === "triggered") return false;
  return costEffectsFor(
    item,
    costPoolFor(state, item, defs, providers),
    state,
    defs,
    providers,
    true,
  ).some(
    (effect) =>
      effect.op.kind === "modifyCost" &&
      effect.op.appliesTo !== "optionalAdditional" &&
      discountOf(effect.op)?.component === "either",
  );
}

/**
 * The optional-additional component choices still undecided for `item`: one
 * per optional additional cost paid and optional-additional "either" discount
 * that applies to it.
 */
export function undecidedOptionalAdditionalComponentKeys(
  state: GameState,
  item: ChainItem,
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[] = EFFECT_PROVIDERS,
): string[] {
  const effects = costEffectsFor(
    item,
    costPoolFor(state, item, defs, providers),
    state,
    defs,
    providers,
  );
  const paid = new Set(optionalPaidOf(item));
  const additions = effects.filter(
    (effect) =>
      effect.op.kind === "modifyCost" &&
      effect.op.additional?.optional === true &&
      paid.has(effect.id),
  );
  const modifiers = effects.filter(
    (effect) =>
      effect.op.kind === "modifyCost" &&
      effect.op.appliesTo === "optionalAdditional" &&
      discountOf(effect.op)?.component === "either",
  );
  const keys: string[] = [];
  for (const addition of additions) {
    if (addition.op.kind !== "modifyCost" || addition.op.additional === undefined) continue;
    const pool = addition.op.additional.cost;
    if ((pool.energy ?? 0) <= 0 && (pool.power ?? []).length === 0) continue;
    for (const modifier of modifiers) {
      const key = optionalAdditionalComponentKey(addition.id, modifier.id);
      if (storedComponentOf(item, key) === undefined && !keys.includes(key)) keys.push(key);
    }
  }
  return keys;
}

/**
 * Tries the combinations of undecided optional-additional components until
 * `attempt` returns a value (the first affordable payment). The trial item is
 * copied with the candidate components in `payload.costComponents`; nothing
 * is stored unless the caller keeps it.
 */
export function tryOptionalAdditionalComponents<T>(
  item: ChainItem,
  keys: readonly string[],
  attempt: (candidate: ChainItem) => T | null,
): T | null {
  if (keys.length === 0) return attempt(item);
  const raw = item.payload.costComponents;
  const existing =
    raw !== null && typeof raw === "object" && !Array.isArray(raw)
      ? { ...(raw as Record<string, unknown>) }
      : {};
  let found: T | null = null;
  const chosen: Record<string, "energy" | "power"> = {};
  const walk = (index: number): void => {
    if (found !== null) return;
    if (index === keys.length) {
      const candidate: ChainItem = {
        ...item,
        payload: {
          ...item.payload,
          costComponents: { ...existing, ...chosen },
        },
      };
      const result = attempt(candidate);
      if (result !== null) found = result;
      return;
    }
    const key = keys[index]!;
    for (const component of ["power", "energy"] as const) {
      chosen[key] = component;
      walk(index + 1);
      if (found !== null) return;
    }
    delete chosen[key];
  };
  walk(0);
  return found;
}

/**
 * Step 2 (356.4.c): for each optional additional cost the play pays that an
 * "optional additional costs cost [E] or [A] less" modifier reduces, its
 * controller chooses the component reduced. Runs after the optional cost
 * choices, so it is only asked for costs actually paid.
 */
export const chooseOptionalAdditionalComponents: ChooseHook = (draft, item, env) => {
  if (item.kind !== "card" || item.origin === "triggered") return;
  const state = draft as GameState;
  const providers = env.rules?.effectProviders ?? EFFECT_PROVIDERS;
  if (!env.choose)
    throw new InternalEngineError("chooseOptionalAdditionalComponents needs a chooser");
  const keys = undecidedOptionalAdditionalComponentKeys(
    state,
    item as ChainItem,
    env.defs,
    providers,
  );
  if (keys.length === 0) return;
  const raw = item.payload.costComponents;
  const existing =
    raw !== null && typeof raw === "object" && !Array.isArray(raw)
      ? { ...(raw as Record<string, unknown>) }
      : {};
  for (const key of keys) {
    const earlierAwaits = env.hasAwaitingChoice?.() === true;
    const answer = env.choose(costComponentKey(key), item.controller, {
      kind: "chooseCostComponent",
    });
    if (answer === undefined) {
      if (earlierAwaits) env.markPendingCostChoice?.();
      return;
    }
    if (answer !== "Energy" && answer !== "Power") {
      throw new InternalEngineError(`Unexpected cost component answer ${String(answer)}`);
    }
    existing[key] = answer === "Energy" ? "energy" : "power";
    item.payload = { ...item.payload, costComponents: { ...existing } };
  }
};

/**
 * The built-in cost hook (step 3 of the pipeline, `finalize.ts`): `totalCost`
 * with the cost modifiers active now.
 */
export const costModifiersHook: CostHook = (state, item, cost, env) => {
  const providers = env.rules?.effectProviders ?? EFFECT_PROVIDERS;
  const total = totalCost(
    state,
    item,
    { baseCost: cost, optionalPaid: optionalPaidOf(item) },
    costPoolFor(state, item, env.defs, providers),
    {
      defs: env.defs,
      providers,
      ...(env.assumeChoosesSource === undefined ? {} : { assumeChoosesSource: true }),
      ...(env.possibleTargets === undefined ? {} : { possibleTargets: env.possibleTargets }),
    },
  );
  return { energy: total.energy, power: total.power };
};

/* ---------------------------------------------------------------- */
/*  Non-standard costs (356.7, 357.2)                               */
/* ---------------------------------------------------------------- */

/** Whether a card may die now; a test or a future "can't die" effect says no. */
export type CanDie = (state: GameState, id: CardInstanceId) => boolean;

/** By default, anything on the board can die. */
const ON_BOARD_CAN_DIE: CanDie = (state, id) => isOnBoard(state, id);

/**
 * `base` that also pays "kill this" (`killSelf`, 203.1): the source dies
 * (429). When it cannot (it left the board, or `canDie` says no), the cost
 * cannot be paid (203.3). The rest of the cost goes to `base`.
 */
export function withKillSelfCosts(base: CostPayer, canDie: CanDie = ON_BOARD_CAN_DIE): CostPayer {
  const rest = (cost: CostExpr): CostExpr =>
    Object.fromEntries(Object.entries(cost).filter(([key]) => key !== "killSelf")) as CostExpr;
  const killable = (state: GameState, env: StepEnv) => {
    const source = env.frame.source;
    return source !== null && isOnBoard(state, source) && canDie(state, source);
  };
  return Object.freeze<CostPayer>({
    canPay: (state, cost, payer, env) =>
      (!cost.killSelf || killable(state, env)) && base.canPay(state, rest(cost), payer, env),
    pay: (draft, cost, payer, env) => {
      if (cost.killSelf) {
        const source = env.frame.source!;
        killUnits(
          draft,
          [source],
          { cause: "instruction", attributedTo: source, rules: env.ctx.rules },
          env.ctx.events,
        );
      }
      return base.pay(draft, rest(cost), payer, env);
    },
    ...(base.maxAny ? { maxAny: base.maxAny.bind(base) } : {}),
  });
}

/**
 * `base` that also pays "banish this" (`banishSelf`, 203.1): the source goes
 * from the board to its owner's Banishment as a new object (124). When it
 * cannot (it is off the board), the cost cannot be paid (203.3).
 */
export function withBanishSelfCosts(base: CostPayer): CostPayer {
  const rest = (cost: CostExpr): CostExpr =>
    Object.fromEntries(Object.entries(cost).filter(([key]) => key !== "banishSelf")) as CostExpr;
  const banishable = (state: GameState, env: StepEnv): boolean => {
    const source = env.frame.source;
    return source !== null && Object.hasOwn(state.cards, source) && isOnBoard(state, source);
  };
  return Object.freeze<CostPayer>({
    canPay: (state, cost, payer, env) =>
      (!cost.banishSelf || banishable(state, env)) && base.canPay(state, rest(cost), payer, env),
    pay: (draft, cost, payer, env) => {
      if (cost.banishSelf) {
        const source = env.frame.source;
        if (source === null || !banishable(draft as GameState, env)) {
          throw new InternalEngineError("The object to banish is not on the board");
        }
        const owner = draft.cards[source]!.owner;
        moveCard(
          draft,
          source,
          { zone: "banishment", seat: owner },
          {
            events: env.ctx.events,
            onArrival: (banishedId) =>
              env.ctx.events.push({
                kind: "banished",
                card: source,
                owner,
                banishedId,
                by: payer,
              }),
          },
        );
        markCleanup(draft, "boardChange");
      }
      return base.pay(draft, rest(cost), payer, env);
    },
    ...(base.maxAny ? { maxAny: base.maxAny.bind(base) } : {}),
  });
}

/**
 * `base` that also pays "disempower this" (`disempowerSelf`): the source must
 * be Empowered (828) and stops being Empowered. The rest of the cost goes to
 * `base`.
 */
export function withDisempowerSelfCosts(base: CostPayer): CostPayer {
  const rest = (cost: CostExpr): CostExpr =>
    Object.fromEntries(
      Object.entries(cost).filter(([key]) => key !== "disempowerSelf"),
    ) as CostExpr;
  const empowered = (state: GameState, env: StepEnv): boolean => {
    const source = env.frame.source;
    return source !== null && state.cards[source]?.empowered === true;
  };
  return Object.freeze<CostPayer>({
    canPay: (state, cost, payer, env) =>
      (!cost.disempowerSelf || empowered(state, env)) && base.canPay(state, rest(cost), payer, env),
    pay: (draft, cost, payer, env) => {
      if (cost.disempowerSelf) {
        const source = env.frame.source;
        if (source === null || !empowered(draft as GameState, env)) {
          throw new InternalEngineError("The object to disempower is not Empowered");
        }
        delete draft.cards[source]!.empowered;
        delete draft.cards[source]!.empowerTimes;
        markCleanup(draft, "statusChange");
      }
      return base.pay(draft, rest(cost), payer, env);
    },
    ...(base.maxAny ? { maxAny: base.maxAny.bind(base) } : {}),
  });
}

/**
 * `base` that also pays "exhaust this" (`exhaustSelf`, 135.2.e.2, 203.1):
 * the source must be ready on the board (or a legend in the Legend Zone, or a
 * rune in a Base), and is exhausted. The rest of the cost goes to `base`.
 */
export function withExhaustSelfCosts(base: CostPayer): CostPayer {
  const rest = (cost: CostExpr): CostExpr =>
    Object.fromEntries(Object.entries(cost).filter(([key]) => key !== "exhaustSelf")) as CostExpr;
  const exhaustable = (state: GameState, env: StepEnv): boolean => {
    const source = env.frame.source;
    if (source === null || !Object.hasOwn(state.cards, source)) return false;
    const where = locateCard(state, source);
    const zone = where?.zone;
    return (
      (zone === "base" || zone === "battlefield" || zone === "legendZone") &&
      state.cards[source]!.exhausted !== true
    );
  };
  return Object.freeze<CostPayer>({
    canPay: (state, cost, payer, env) =>
      (!cost.exhaustSelf || exhaustable(state, env)) && base.canPay(state, rest(cost), payer, env),
    pay: (draft, cost, payer, env) => {
      if (cost.exhaustSelf) {
        const source = env.frame.source;
        if (source === null || !exhaustable(draft as GameState, env)) {
          throw new InternalEngineError("The object to exhaust is not ready on the board");
        }
        draft.cards[source]!.exhausted = true;
        env.ctx.events.push({ kind: "exhausted", card: source, by: payer });
        markCleanup(draft, "statusChange");
      }
      return base.pay(draft, rest(cost), payer, env);
    },
    ...(base.maxAny ? { maxAny: base.maxAny.bind(base) } : {}),
  });
}

/* ---------------------------------------------------------------- */
/*  Applied costs (204.4)                                           */
/* ---------------------------------------------------------------- */

export interface AppliedCostContext {
  readonly defs: CardDefinitionMap;
  readonly rules: EngineRules;
  /** Where the payment's events go. */
  readonly events: GameEvent[];
  /** The object whose ability applies the cost ("this" in the cost), if any. */
  readonly source: CardInstanceId | null;
}

/**
 * 204.4: `seat` pays `cost`, applied to a game action ("must pay …"), as the
 * action is performed: through the rules' cost payer, with no chain and no
 * Priority (204.4.b). Returns whether it was paid: when it cannot be, nothing
 * changes and the caller does not perform the action (204.4.c). Whether the
 * player wants to pay is the caller's question.
 */
export function payAppliedCost(
  draft: Draft<GameState>,
  seat: Seat,
  cost: CostExpr,
  { defs, rules, events, source }: AppliedCostContext,
): boolean {
  const env = appliedCostEnv(seat, cost, { defs, rules, events, source });
  if (!rules.costPayer.canPay(draft as GameState, cost, seat, env)) return false;
  rules.costPayer.pay(draft, cost, seat, env);
  return true;
}

function appliedCostEnv(
  seat: Seat,
  _cost: CostExpr,
  { defs, rules, events, source }: AppliedCostContext,
): StepEnv {
  const frame: ExecutorFrame = { source, controller: seat, bindings: {}, targets: {}, modes: [] };
  return {
    frame,
    evalCtx: { defs, rules, source, controller: seat, bindings: {} },
    ctx: { defs, rules, events },
  };
}

/** 204.4: whether `seat` can pay `cost` as an applied cost now. */
export function canPayAppliedCost(
  state: GameState,
  seat: Seat,
  cost: CostExpr,
  context: AppliedCostContext,
): boolean {
  const env = appliedCostEnv(seat, cost, context);
  return context.rules.costPayer.canPay(state, cost, seat, env);
}
