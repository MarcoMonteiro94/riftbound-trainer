/**
 * The Add step (430, 166–168): put Energy and Power in "you"'s Rune Pool.
 * Every ability that says "Add" adds to its controller's pool (166.1, 168),
 * whatever its source: a rune, a gear, a unit or a legend.
 *
 * - `energy`: that much Energy ([1], [2]…, 162).
 * - `power`: one Power per symbol. A domain symbol adds that domain's Power;
 *   [C] the domain of the source (163.2.a.1: a basic rune's own domain), or
 *   universal Power when the source has no domain; [A] universal Power
 *   (163.2.b), which pays a symbol of any domain.
 * - `universal`: that much universal Power ("Add that much [A]").
 * - `spendOnly`: the resource may only pay some kinds of cost ("Spend this
 *   Energy only to play spells", "Use only during showdowns"); it is kept in
 *   the pool's `restricted` entries and checked by `payCost` (430.3, 381).
 *
 * The step itself never waits: an Add resolves at once (430.2). It reports
 * `did: true` when it added something, and binds the total it added.
 */

import type { Draft } from "immer";
import { InternalEngineError } from "../../errors";
import type {
  CardDefinition,
  CardDefinitionMap,
  CardInstanceId,
  Domain,
  GameState,
  PowerSymbol,
  ResourceRestriction,
  RestrictedResource,
  RunePool,
  Seat,
} from "../../types";
import type { Ability } from "../ability";
import type { Amount } from "../amount";
import type { PlayerExpr } from "../condition";
import { evaluateAmount, seatOfPlayer } from "../evaluate";
import { isIllegalIntentError } from "../../errors";
import { payCost, spendContext } from "../../runes";
import { decisionPayment } from "../../payment";
import type { PaidCost } from "../../decision-kinds";
import type { EngineRules } from "../../chain";
import type { PayWithEntry } from "../../intents";
import { recordSpent } from "../../turn-counters";
import { activeEffects, definitionsMayHavePassiveOp } from "../passives";
import { BONUS_ADD_EFFECTS } from "../../effect-filters";
import { matchesFilter } from "../evaluate";
import type { CostExpr } from "../cost";
import type { CostPayer, StepEnv, StepHandler } from "../interpreter";
import type { ObjectFilter } from "../filter";
import type { Step } from "../step";

/** 430: "Add [energy][power…]" to your Rune Pool. */
export interface AddStep {
  readonly kind: "add";
  readonly energy?: Amount;
  readonly power?: readonly PowerSymbol[];
  /** Universal Power ([A]) by amount: "Add that much [A]". */
  readonly universal?: Amount;
  /** Whose Rune Pool receives the Add ("you" by default, the acting player). */
  readonly player?: PlayerExpr;
  /** "Spend this … only to …": restriction carried by the added resources. */
  readonly spendOnly?: ResourceRestriction;
  readonly bind?: string;
}

declare module "../step" {
  interface StepKinds {
    add: AddStep;
  }
}

function wholeAmount(state: GameState, amount: Amount | undefined, env: StepEnv): number {
  if (amount === undefined) return 0;
  const value = evaluateAmount(state, amount, env.evalCtx);
  if (!Number.isInteger(value) || value < 0) {
    throw new InternalEngineError(`add needs a whole number, not ${value}`);
  }
  return value;
}

/**
 * The source's definition. A source that paid its cost by leaving the board
 * ("Recycle this") is read where it went: the frame names the object it
 * became (last known information of the same card).
 */
function sourceDef(state: GameState, env: StepEnv): CardDefinition | undefined {
  const { source } = env.frame;
  if (source === null) return undefined;
  const card = Object.hasOwn(state.cards, source) ? state.cards[source] : undefined;
  if (!card) return undefined;
  return Object.hasOwn(env.ctx.defs, card.defId) ? env.ctx.defs[card.defId] : undefined;
}

/**
 * Where one Power symbol of an Add goes: a domain, or universal Power. [C]
 * of a multi-domain source would be the player's choice; no card does that
 * (no non-basic rune exists), so it is an engine bug until one does. The
 * script/card guard (`findUnmodelledUses`) refuses such cards up front; this
 * is the last-resort guard if a definition bypasses it.
 */
function powerDestination(
  state: GameState,
  symbol: PowerSymbol,
  env: StepEnv,
): Domain | "universal" {
  if (symbol === "A") return "universal";
  if (symbol !== "C") return symbol;
  const domains = sourceDef(state, env)?.domains ?? [];
  if (domains.length === 0) return "universal";
  if (domains.length === 1) return domains[0]!;
  const name = sourceDef(state, env)?.name ?? "the source";
  throw new InternalEngineError(
    `Add [C] from ${name} with several domains is not modelled (163.2.a.1)`,
  );
}

/**
 * Whether `step` holds an Add [C] that a source of `domains` cannot resolve
 * (several domains: the player's choice, not modelled). Activating such an
 * ability is rejected up front instead of failing mid-resolution, including
 * when the Add is nested in control steps or a created Delayed Ability.
 */
export function addsUnresolvedC(step: Step, domains: readonly Domain[]): boolean {
  if (domains.length < 2) return false;
  switch (step.kind) {
    case "add":
      return step.power?.includes("C") ?? false;
    case "sequence":
      return step.steps.some((inner) => addsUnresolvedC(inner, domains));
    case "if":
      return (
        addsUnresolvedC(step.then, domains) ||
        (step.else !== undefined && addsUnresolvedC(step.else, domains))
      );
    case "may":
      return addsUnresolvedC(step.step, domains);
    case "chooseMode":
      return step.modes.some((inner) => addsUnresolvedC(inner, domains));
    case "eachPlayer":
      return addsUnresolvedC(step.step, domains);
    case "repeat":
      return addsUnresolvedC(step.step, domains);
    case "payToDo":
      return addsUnresolvedC(step.step, domains);
    case "ifYouDid":
      return (
        addsUnresolvedC(step.then, domains) ||
        (step.else !== undefined && addsUnresolvedC(step.else, domains))
      );
    case "doThis":
      return addsUnresolvedC(step.step, domains);
    case "doModes":
      return step.modes.some((mode) => mode.some((inner) => addsUnresolvedC(inner, domains)));
    case "createDelayed":
      return delayedAddsUnresolvedC(step.delayed.ability, domains);
    default:
      return false;
  }
}

function delayedAddsUnresolvedC(ability: Ability, domains: readonly Domain[]): boolean {
  switch (ability.kind) {
    case "passive":
      return false;
    case "replacement":
      return (
        ability.replaceWith !== "skip" &&
        ability.replaceWith.some(
          (item) =>
            "kind" in item && !isStepModifier(item.kind) && addsUnresolvedC(item as Step, domains),
        )
      );
    case "activated":
    case "triggered":
      return addsUnresolvedC(ability.effect, domains);
  }
}

function isStepModifier(kind: string): boolean {
  return kind === "modifyEntry" || kind === "modifyPlayToken" || kind === "modifyEvent";
}

/**
 * Whether the source of an Add step matches a `bonusAdd` filter. A source
 * that paid its cost by leaving the board (killing itself, Gold's [ADD]) is
 * gone from `state.cards`; the resolving chain item's payload still carries
 * its definition id, so the basic type/name/defId/controller filters keep
 * working without storing anything else in the state.
 */
function sourceMatches(
  state: GameState,
  source: CardInstanceId,
  filter: ObjectFilter,
  env: StepEnv,
): boolean {
  if (Object.hasOwn(state.cards, source)) {
    return matchesFilter(state, source, filter, env.evalCtx, { anyZone: true });
  }
  const item = state.chain.items.find((candidate) => candidate.id === state.chain.resolvingItem);
  const defId =
    item?.sourceId === source
      ? (item.payload as { readonly defId?: string } | undefined)?.defId
      : undefined;
  if (defId === undefined || !Object.hasOwn(env.ctx.defs, defId)) return false;
  if (filter.name !== undefined || filter.defId !== undefined || filter.type !== undefined) {
    const def = env.ctx.defs[defId]!;
    if (filter.name !== undefined && def.name !== filter.name) return false;
    if (filter.defId !== undefined && defId !== filter.defId) return false;
    if (filter.type !== undefined) {
      const types = typeof filter.type === "string" ? [filter.type] : filter.type;
      if (!types.includes(def.type)) return false;
    }
  }
  if (filter.controller !== undefined && filter.controller !== "friendly") return false;
  return Object.keys(filter).every(
    (key) => key === "type" || key === "name" || key === "defId" || key === "controller",
  );
}

const add: StepHandler<AddStep> = {
  run: (draft: Draft<GameState>, step, env) => {
    const state = draft as GameState;
    let energy = wholeAmount(state, step.energy, env);
    const universal = wholeAmount(state, step.universal, env);
    const seat =
      step.player === undefined
        ? env.frame.controller
        : seatOfPlayer(state, env.evalCtx, step.player, env.ctx.events);
    const pool = draft.runePools[seat];
    const addedPower: Partial<Record<Domain, number>> = {};
    let addedUniversal = universal;
    const addPower = (symbols: readonly PowerSymbol[] | undefined) => {
      for (const symbol of symbols ?? []) {
        const where = powerDestination(state, symbol, env);
        if (where === "universal") addedUniversal += 1;
        else addedPower[where] = (addedPower[where] ?? 0) + 1;
      }
    };
    addPower(step.power);
    const mayBonusAdd =
      definitionsMayHavePassiveOp(env.ctx.defs, "bonusAdd") ||
      state.effects.some((effect) => effect.op.kind === "bonusAdd") ||
      state.delayed.length > 0;
    if (env.frame.source !== null && mayBonusAdd) {
      for (const effect of activeEffects(
        state,
        env.ctx.defs,
        env.ctx.rules.effectProviders,
        BONUS_ADD_EFFECTS,
      )) {
        if (effect.op.kind !== "bonusAdd" || effect.target !== env.frame.controller) continue;
        if (!sourceMatches(state, env.frame.source, effect.op.source, env)) {
          continue;
        }
        energy += effect.op.energy ?? 0;
        addPower(effect.op.power);
      }
    }
    const addedPowerTotal = Object.values(addedPower).reduce((sum, amount) => sum + amount, 0);
    const total = energy + addedUniversal + addedPowerTotal;
    if (step.spendOnly === undefined) {
      pool.energy += energy;
      pool.universal += addedUniversal;
      for (const [domain, amount] of Object.entries(addedPower) as [Domain, number][]) {
        pool.power[domain] += amount;
      }
    } else if (total > 0) {
      const entry: RestrictedResource = {
        only: step.spendOnly,
        energy,
        power: addedPower,
        universal: addedUniversal,
      };
      pool.restricted = [...(pool.restricted ?? []), entry];
    }
    return { did: total > 0, value: total };
  },
};

/** The handlers of this file, by step kind, for `STEP_HANDLERS`. */
export const RESOURCE_STEP_HANDLERS: Readonly<Record<string, StepHandler>> = Object.freeze({
  add: add as StepHandler,
});

/* ---------------------------------------------------------------- */
/*  Paying from the Rune Pool                                       */
/* ---------------------------------------------------------------- */

/**
 * The cost without its Energy and Power, for the next payer. A `payAny`
 * stays: an amount nobody chose (outside `maxAny`'s question, or of Power)
 * is not this payer's, so the base refuses it.
 */
function nonPool(cost: CostExpr): CostExpr {
  return Object.fromEntries(
    Object.entries(cost).filter(([key]) => key !== "energy" && key !== "power"),
  ) as CostExpr;
}

/** The domains of the effect's source, for a [C] symbol of its cost. */
export const sourceDomainsOf = (state: GameState, env: StepEnv): readonly Domain[] =>
  sourceDef(state, env)?.domains ?? [];

/** The pool left after paying the Energy and Power of `cost`, or null when it cannot. */
function poolAfter(state: GameState, cost: CostExpr, payer: Seat, env: StepEnv): RunePool | null {
  const left = payCost(
    state.runePools[payer],
    { energy: cost.energy ?? 0, power: [...(cost.power ?? [])] },
    sourceDef(state, env)?.domains ?? [],
    { context: spendContext(state, { kind: "other" }) },
  );
  return isIllegalIntentError(left) ? null : left;
}

/** The Energy and Power of a cost paid at resolution, and one way to pay them now. */
export interface ResolutionPayment {
  /** Absent when the cost has no Energy or Power. */
  readonly pays?: PaidCost;
  /** The Add abilities that fill what the Rune Pool lacks (430.3). */
  readonly payWith: readonly PayWithEntry[];
}

/** `cost` without its Energy and Power: what the pool payment below does not cover. */
export const withoutPoolParts = (cost: CostExpr): CostExpr => nonPool(cost);

/**
 * How `payer` can pay the Energy and Power of a cost inside an instruction or
 * an optional replacement (204.3.a, 357.1.a, 430.3): the Rune Pool plus their
 * runes and other Add abilities. Null when nothing covers it. The other parts
 * of the cost (XP, exhaust, kill…) are the caller's to check.
 */
export function poolPayment(
  state: GameState,
  cost: CostExpr,
  payer: Seat,
  domains: readonly Domain[],
  defs: CardDefinitionMap,
  rules: EngineRules,
): ResolutionPayment | null {
  const pool = { energy: cost.energy ?? 0, power: [...(cost.power ?? [])] };
  if (pool.energy === 0 && pool.power.length === 0) return { payWith: [] };
  const context = spendContext(state, { kind: "other" });
  const payWith = decisionPayment(state, payer, pool, defs, domains, rules, context, {
    useKill: true,
  });
  if (payWith === null) return null;
  return { pays: { cost: pool, domains, use: { kind: "other" } }, payWith };
}

/** No player has this many runes and Gold: the ceiling of "pay any amount". */
const MAX_ANY = 100;

/**
 * `base` that also pays the Energy and Power of a cost inside an instruction
 * from the payer's Rune Pool (204.3, 131), [C] read against the effect's
 * source. "Pay any amount of Energy" lets the player choose up to what the
 * pool and their Add abilities can still pay beyond the cost's other Energy
 * (`maxAny`). The rest of the cost
 * goes to `base`.
 */
export function withPoolCosts(base: CostPayer): CostPayer {
  return Object.freeze<CostPayer>({
    canPay: (state, cost, payer, env) =>
      poolAfter(state, cost, payer, env) !== null && base.canPay(state, nonPool(cost), payer, env),
    pay: (draft, cost, payer, env) => {
      const left = poolAfter(draft as GameState, cost, payer, env);
      if (left === null) {
        throw new InternalEngineError(`${payer} cannot pay ${JSON.stringify(cost)} from the pool`);
      }
      draft.runePools[payer] = left;
      recordSpent(draft, payer, {
        energy: cost.energy ?? 0,
        power: cost.power?.length ?? 0,
      });
      return base.pay(draft, nonPool(cost), payer, env);
    },
    maxAny: (state, cost, payer, env) => {
      const of = cost.payAny?.of;
      if (of !== "energy" && of !== "power") return null;
      const domains = sourceDef(state, env)?.domains ?? [];
      const affordable = (amount: number) => {
        const extra =
          of === "energy"
            ? { energy: (cost.energy ?? 0) + amount, power: cost.power }
            : {
                energy: cost.energy,
                power: [...(cost.power ?? []), ...Array<PowerSymbol>(amount).fill("A")],
              };
        return poolPayment(state, extra, payer, domains, env.ctx.defs, env.ctx.rules) !== null;
      };
      let max = 0;
      while (max < MAX_ANY && affordable(max + 1)) max += 1;
      return max;
    },
  });
}
