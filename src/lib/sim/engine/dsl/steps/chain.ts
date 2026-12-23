/**
 * Steps on chain items: Counter (426) and making new choices (750–755). Both
 * act on a Finalized item chosen as a target (`choose { type: "spell" |
 * "ability" }`, 355.9.a.2): a spell is named by its card, an ability by its
 * item id (`abilityItemOf` in `evaluate.ts`).
 *
 * - **Counter** (426.1.a): the item does nothing and leaves the chain. A card
 *   goes to its owner's Trash as a new object (426.1.a.1, 124) through
 *   `moveCard`, which marks the Cleanups of 319.1 and 319.5; an ability just
 *   leaves (`removeFromChain`). No cost is refunded (426.1.c). Emits
 *   `countered`. Removing a trigger for want of targets or payment is not a
 *   Counter (403.4.a, 405.2.a): that is `removeFromChain` alone.
 * - **newChoices** (750–755): the item's controller remakes all its target
 *   choices in order (753), with the same legality as when it was played
 *   (753.1, 753.3). With no legal way to remake them the instruction is
 *   negated (753.2). The costs of the new choices are ignored (755): no cost
 *   hook runs.
 *
 * Neither acts on the item resolving now (359.3.e.15: it would stop its own
 * execution; no card does that yet, so it is not supported).
 */

import type { Draft } from "immer";
import { chainExitZone, removeFromChain } from "../../chain";
import { IllegalIntentError, InternalEngineError, isIllegalIntentError } from "../../errors";
import { canonicalPayment } from "../../payment";
import { poolPayment, withoutPoolParts } from "./resources";
import { hasRestriction } from "../../restrictions";
import { payCost, spendContext } from "../../runes";
import type {
  CardDefinition,
  CardDefinitionMap,
  CardInstanceId,
  ChainItem,
  ChainItemId,
  DecisionValue,
  GameState,
  Seat,
} from "../../types";
import { moveCard, type ZoneRef } from "../../zones";
import type { BoundRef } from "../amount";
import type { CostExpr } from "../cost";
import type { BoundValue } from "../evaluate";
import type { StepEnv, StepHandler, StepOutcome } from "../interpreter";
import { isFreeCost } from "../interpreter";
import { seatOfPlayer } from "../evaluate";
import { pushCarriedTrigger } from "../reflexive";
import type { PlayerExpr } from "../condition";
import {
  effectOfItem,
  executionBind,
  executionsOf,
  executionView,
  recordNewTargets,
  frameOfItem,
  remadeSpecs,
  revalidateTargets,
  splitBonusOf,
  remakeOptions,
  targetRequest,
  type TargetSpec,
} from "../targets";
import { NO_DESTINATION, pendingDestinations } from "../destinations";

/** 426.1.a.1: where a countered card goes instead of its owner's Trash. */
export type CounterDestination = "hand" | "trash" | "banish";

/** 426.3: "Counter [a spell or ability on the chain]", chosen as a target. */
export interface CounterStep {
  readonly kind: "counter";
  readonly target: BoundRef;
  readonly bind?: string;
  /** 426.1.a.1: an alternate destination for a countered card (default: Trash). */
  readonly destination?: CounterDestination;
  /**
   * "Counter … unless its controller pays [cost]" (426): the target item's
   * controller is asked to pay; paying negates the Counter.
   */
  readonly unlessPays?: CostExpr;
}

/**
 * "Its controller may play this spell again for [cost]": the chosen player may
 * pay `cost` to put a new Chain item for this spell's effect on the chain,
 * controlled by them (with its targets chosen again when it is finalized).
 */
export interface PlayAgainStep {
  readonly kind: "playAgain";
  readonly player?: PlayerExpr;
  readonly cost?: CostExpr;
}

/** 751: "Choose new targets for [a spell or ability on the chain]", by its controller. */
export interface NewChoicesStep {
  readonly kind: "newChoices";
  readonly target: BoundRef;
  readonly bind?: string;
}

/**
 * 820.1.d: starts an additional execution of a [Repeat]: the targets and modes
 * chosen for it as the spell was played (820.2) replace the previous ones, and
 * the bindings go back to what the spell began resolving with. The engine puts
 * it between two executions of the spell's effect (`runSpellScript`); no script
 * writes it.
 */
export interface RepeatExecutionStep {
  readonly kind: "repeatExecution";
  /** 2 for the second execution, and so on. */
  readonly execution: number;
  readonly bindings: Readonly<Record<string, BoundValue>>;
}

declare module "../step" {
  interface StepKinds {
    counter: CounterStep;
    playAgain: PlayAgainStep;
    newChoices: NewChoicesStep;
    repeatExecution: RepeatExecutionStep;
  }
}

/** The object id a filter names an item by: its card, or the item itself. */
function objectIdOf(item: ChainItem): CardInstanceId {
  return item.kind === "card" ? item.sourceId! : (item.id as unknown as CardInstanceId);
}

/** The Finalized items `target` names, in chain order, never the one resolving. */
function itemsOf(state: GameState, target: BoundRef, env: StepEnv): ChainItem[] {
  const bound = env.frame.bindings[target.bound] ?? env.frame.targets[target.bound];
  if (!Array.isArray(bound)) return [];
  const ids = bound as readonly CardInstanceId[];
  return state.chain.items.filter(
    (item) =>
      item.status === "finalized" &&
      item.id !== state.chain.resolvingItem &&
      ids.includes(objectIdOf(item)),
  );
}

const counterHandler: StepHandler<CounterStep> = {
  run(draft, step, env): StepOutcome {
    const items = itemsOf(draft as GameState, step.target, env);
    return counterItems(draft, step, env, items.map(objectIdOf), []);
  },
  resume(draft, step, answer, env, memo): StepOutcome {
    const saved = memo as unknown as CounterMemo;
    const [current, ...rest] = saved.ids;
    const done = [...saved.done];
    if (current !== undefined) {
      const item = liveItem(draft as GameState, current);
      if (item !== undefined) {
        if (answer === true) {
          if (step.unlessPays !== undefined) payUnlessPays(draft, item, step.unlessPays, env);
        } else if (!counterBlocked(draft as GameState, item, env)) {
          done.push(counterItem(draft, item, step.destination, env));
        }
      }
    }
    return counterItems(draft, step, env, rest, done);
  },
};

/** What `counter` keeps between the questions it asks. */
interface CounterMemo {
  /** The object id being answered first, then the ones still to counter. */
  readonly ids: readonly CardInstanceId[];
  readonly done: readonly CardInstanceId[];
}

/** The live Finalized item on the chain with object id `id`. */
function liveItem(state: GameState, id: CardInstanceId): ChainItem | undefined {
  return state.chain.items.find(
    (item) =>
      item.status === "finalized" &&
      item.id !== state.chain.resolvingItem &&
      objectIdOf(item) === id,
  );
}

/** Whether a rule prohibits Countering `item` (426, "This can't be countered"). */
function counterBlocked(state: GameState, item: ChainItem, env: StepEnv): boolean {
  const providers = env.ctx.rules.effectProviders;
  if (hasRestriction(state, env.ctx.defs, item.controller, "counter", providers)) return true;
  return (
    item.kind === "card" &&
    hasRestriction(state, env.ctx.defs, item.sourceId!, "counter", providers)
  );
}

/** The domains of the effect's source, for a [C] symbol in its "unless pays" cost. */
function sourceDomains(state: GameState, env: StepEnv): CardDefinition["domains"] {
  const source = env.frame.source;
  const instance = source === null ? undefined : state.cards[source];
  const def = instance === undefined ? undefined : env.ctx.defs[instance.defId];
  return def?.domains ?? [];
}

/** The env of the target item's controller, paying its own "unless pays" cost. */
function payerEnv(env: StepEnv, item: ChainItem): StepEnv {
  return {
    ...env,
    frame: { ...env.frame, controller: item.controller },
    evalCtx: { ...env.evalCtx, controller: item.controller },
  };
}

/** Whether the target item's controller can pay `cost` now (pool plus runes, or other parts). */
function canPayUnless(state: GameState, item: ChainItem, cost: CostExpr, env: StepEnv): boolean {
  const pool = { energy: cost.energy ?? 0, power: [...(cost.power ?? [])] };
  const domains = sourceDomains(state, env);
  const context = spendContext(state, { kind: "other" });
  if (canonicalPayment(state, item.controller, pool, env.ctx.defs, domains, context) === null) {
    return false;
  }
  const { energy: _energy, power: _power, ...rest } = cost;
  void _energy;
  void _power;
  return (
    isFreeCost(rest) ||
    env.ctx.rules.costPayer.canPay(state, rest, item.controller, payerEnv(env, item))
  );
}

/** Pay the "unless pays" cost for the item's controller, once they answered yes. */
function payUnlessPays(
  draft: Draft<GameState>,
  item: ChainItem,
  cost: CostExpr,
  env: StepEnv,
): void {
  const state = draft as GameState;
  const pool = { energy: cost.energy ?? 0, power: [...(cost.power ?? [])] };
  const domains = sourceDomains(state, env);
  if (pool.energy > 0 || pool.power.length > 0) {
    const left = payCost(draft.runePools[item.controller], pool, domains, {
      context: spendContext(state, { kind: "other" }),
    });
    if (isIllegalIntentError(left)) throw left;
    draft.runePools[item.controller] = left;
  }
  const { energy: _energy, power: _power, ...rest } = cost;
  void _energy;
  void _power;
  if (!isFreeCost(rest)) {
    env.ctx.rules.costPayer.pay(draft, rest, item.controller, payerEnv(env, item));
  }
}

/** Run the Counter over `ids`, asking "unless pays" to a target's controller when needed. */
function counterItems(
  draft: Draft<GameState>,
  step: CounterStep,
  env: StepEnv,
  ids: readonly CardInstanceId[],
  done: readonly CardInstanceId[],
): StepOutcome {
  const queue = [...ids];
  const countered = [...done];
  while (queue.length > 0) {
    const id = queue.shift()!;
    const item = liveItem(draft as GameState, id);
    if (item === undefined) continue;
    if (counterBlocked(draft as GameState, item, env)) continue;
    if (
      step.unlessPays !== undefined &&
      canPayUnless(draft as GameState, item, step.unlessPays, env)
    ) {
      const pool = {
        energy: step.unlessPays.energy ?? 0,
        power: [...(step.unlessPays.power ?? [])],
      };
      const hasPool = pool.energy > 0 || pool.power.length > 0;
      const memo: CounterMemo = { ids: [id, ...queue], done: countered };
      return {
        ask: {
          kind: "yesNo",
          yesViable: true,
          ...(hasPool
            ? {
                pays: {
                  cost: pool,
                  domains: sourceDomains(draft as GameState, env),
                  use: { kind: "other" },
                },
              }
            : {}),
        },
        seat: item.controller,
        memo: memo as unknown as DecisionValue,
      };
    }
    countered.push(counterItem(draft, item, step.destination, env));
  }
  return { did: countered.length > 0, value: countered };
}

/** Counter one item: move its card to `destination`, remove an ability, emit `countered`. */
function counterItem(
  draft: Draft<GameState>,
  item: ChainItem,
  destination: CounterStep["destination"],
  env: StepEnv,
): CardInstanceId {
  if (item.kind === "card") {
    const sourceId = item.sourceId!;
    const owner = draft.cards[sourceId]!.owner;
    const to: ZoneRef =
      destination === "hand"
        ? { zone: "hand", seat: owner }
        : destination === "trash"
          ? { zone: "trash", seat: owner }
          : destination === "banish"
            ? { zone: "banishment", seat: owner }
            : chainExitZone(item, owner);
    moveCard(draft, sourceId, to, {
      events: env.ctx.events,
      ...(to.zone === "banishment"
        ? {
            onArrival: (banishedId) =>
              env.ctx.events.push({
                kind: "banished",
                card: sourceId,
                owner,
                banishedId,
                by: env.frame.controller,
              }),
          }
        : {}),
      ...(to.zone === "hand"
        ? {
            onArrival: (handId) =>
              env.ctx.events.push({ kind: "returnedToHand", card: sourceId, owner, handId }),
          }
        : {}),
    });
  } else {
    removeFromChain(draft, item.id, env.ctx);
  }
  env.ctx.events.push({
    kind: "countered",
    seat: item.controller,
    item: item.id,
    itemKind: item.kind,
    source: item.sourceId ?? null,
    by: env.frame.controller,
  });
  return objectIdOf(item);
}

/** What `newChoices` keeps between the questions it asks. */
interface NewChoicesMemo {
  readonly item: ChainItemId;
  readonly execution: number;
  readonly index: number;
  /** Keyed by `executionBind`. */
  readonly chosen: Readonly<Record<string, CardInstanceId[]>>;
  /** Once the targets are remade: the destinations so far, and the one asked. */
  readonly destinations?: Readonly<Record<string, string>>;
  readonly destination?: string;
}

function itemById(draft: Draft<GameState>, id: ChainItemId): Draft<ChainItem> | undefined {
  return draft.chain.items.find((item) => item.id === id && item.status === "finalized");
}

/** 753: every choice of `item`, of each execution of its [Repeat] (820.2). */
function hasRemadeSpecs(state: GameState, item: ChainItem, defs: CardDefinitionMap): boolean {
  return (
    Object.keys(item.frame?.destinations ?? {}).length > 0 ||
    executionsOf(item).some(
      (execution) => remadeSpecs(state, executionView(item, execution), defs).length > 0,
    )
  );
}

/**
 * Ask the choice `index` of `execution` of `item`'s targets, or record them all
 * once every one is remade. The first choice that cannot be made negates the
 * instruction (753.2): nothing changes.
 */
function remakeFrom(
  draft: Draft<GameState>,
  item: ChainItem,
  execution: number,
  index: number,
  chosen: Record<string, CardInstanceId[]>,
  env: StepEnv,
): StepOutcome {
  const state = draft as GameState;
  const all: { bind: string; spec: TargetSpec }[] = [];
  for (const run of executionsOf(item)) {
    const view = executionView(item, run);
    const specs = remadeSpecs(state, view, env.ctx.defs);
    for (const [at, spec] of specs.entries()) {
      const bind = executionBind(spec.bind, run);
      all.push({ bind, spec });
      if (run < execution || (run === execution && at < index)) continue;
      const known = Object.fromEntries(
        specs.slice(0, at).map((done) => [done.bind, chosen[executionBind(done.bind, run)] ?? []]),
      );
      const options = remakeOptions(state, view, specs, at, known, env.ctx);
      if (options === null) return { did: false, value: [] };
      const request = targetRequest(
        spec,
        options,
        splitBonusOf(state, spec, item.controller, env.ctx.defs, env.ctx.rules),
        state,
        env.evalCtx,
        effectOfItem(state, item, env.ctx.defs),
      );
      if (request.max > 0) {
        const memo: NewChoicesMemo = { item: item.id, execution: run, index: at, chosen };
        return {
          ask: run === 1 ? request : { ...request, execution: run },
          seat: item.controller,
          memo: memo as unknown as DecisionValue,
        };
      }
      chosen[bind] = [];
    }
  }
  return remakeDestinations(draft, item, all, chosen, {}, env);
}

/**
 * 752.1: after the targets, the destinations the item chose are chosen again,
 * then everything is recorded. A Move with nowhere to go now, that had
 * somewhere to go before, negates the instruction (753.2).
 */
function remakeDestinations(
  draft: Draft<GameState>,
  item: ChainItem,
  all: readonly { readonly bind: string; readonly spec: TargetSpec }[],
  chosen: Record<string, CardInstanceId[]>,
  destinations: Record<string, string>,
  env: StepEnv,
): StepOutcome {
  const state = draft as GameState;
  const before = item.frame?.destinations ?? {};
  const frame = { ...frameOfItem(item), targets: chosen };
  delete (frame as { destinations?: unknown }).destinations;
  const remade: ChainItem = { ...item, frame };
  for (const run of executionsOf(item)) {
    for (const move of pendingDestinations(state, remade, env.ctx.defs, env.ctx.rules, run)) {
      // Never chosen (asked as it resolves), or already remade.
      if (!Object.hasOwn(before, move.key) || Object.hasOwn(destinations, move.key)) continue;
      if (move.options.length === 0 && before[move.key] !== NO_DESTINATION) {
        return { did: false, value: [] };
      }
      if (move.options.length > 1) {
        const memo: NewChoicesMemo = {
          item: item.id,
          execution: run,
          index: 0,
          chosen,
          destinations,
          destination: move.key,
        };
        return {
          ask: move.request,
          seat: item.controller,
          memo: memo as unknown as DecisionValue,
        };
      }
      destinations[move.key] = move.options[0] ?? NO_DESTINATION;
    }
  }
  const target = itemById(draft, item.id);
  if (!target) throw new InternalEngineError(`newChoices: item ${item.id} left the chain`);
  recordNewTargets(target, all, chosen, env.ctx.events, draft as GameState, destinations);
  return { did: true, value: [objectIdOf(item)] };
}

const newChoicesHandler: StepHandler<NewChoicesStep> = {
  run(draft, step, env): StepOutcome {
    const [item] = itemsOf(draft as GameState, step.target, env);
    // 753.2: nothing to remake (no item, or one that chose nothing) is negated.
    if (item === undefined) return { did: false, value: [] };
    if (!hasRemadeSpecs(draft as GameState, item, env.ctx.defs)) {
      return { did: false, value: [] };
    }
    return remakeFrom(draft, item, 1, 0, {}, env);
  },
  resume(draft, _step, answer, env, memo): StepOutcome {
    const saved = memo as unknown as NewChoicesMemo;
    const item = itemById(draft, saved.item);
    if (!item) throw new InternalEngineError(`newChoices: item ${saved.item} left the chain`);
    const { execution, index } = saved;
    if (saved.destination !== undefined) {
      // The targets are all remade: only the destinations are left.
      const all = executionsOf(item as ChainItem).flatMap((run) =>
        remadeSpecs(draft as GameState, executionView(item as ChainItem, run), env.ctx.defs).map(
          (spec) => ({ bind: executionBind(spec.bind, run), spec }),
        ),
      );
      return remakeDestinations(
        draft,
        item as ChainItem,
        all,
        { ...saved.chosen },
        { ...saved.destinations, [saved.destination]: String(answer) },
        env,
      );
    }
    const view = executionView(item as ChainItem, execution);
    const spec = remadeSpecs(draft as GameState, view, env.ctx.defs)[index]!;
    const chosen = {
      ...saved.chosen,
      [executionBind(spec.bind, execution)]: answer as CardInstanceId[],
    };
    return remakeFrom(draft, item as ChainItem, execution, index + 1, chosen, env);
  },
};

/** The item resolving now: the spell whose [Repeat] runs again. */
function resolvingItem(state: GameState): ChainItem | undefined {
  return state.chain.items.find((candidate) => candidate.id === state.chain.resolvingItem);
}

const repeatExecutionHandler: StepHandler<RepeatExecutionStep> = {
  run(draft, step, env): StepOutcome {
    const state = draft as GameState;
    const item = resolvingItem(state);
    if (item === undefined) throw new InternalEngineError("repeatExecution: nothing is resolving");
    const view = executionView(item, step.execution);
    // 359.3.e: its own targets, checked as this execution begins.
    const next = revalidateTargets(
      state,
      {
        ...env.frame,
        targets: view.frame!.targets,
        modes: view.frame!.modes,
        bindings: step.bindings,
        invalid: [],
      },
      effectOfItem(state, item, env.ctx.defs),
      env.ctx,
    );
    return {
      did: false,
      value: [],
      retarget: next.targets,
      ...(view.frame!.destinations === undefined
        ? {}
        : { redestinations: view.frame!.destinations }),
      remodes: next.modes,
      invalid: next.invalid ?? [],
      rebind: step.bindings,
    };
  },
};

function envAs(env: StepEnv, seat: Seat): StepEnv {
  return {
    ...env,
    frame: { ...env.frame, controller: seat },
    evalCtx: { ...env.evalCtx, controller: seat },
  };
}

const playAgainHandler: StepHandler<PlayAgainStep> = {
  run(draft, step, env): StepOutcome {
    const state = draft as GameState;
    const seat = seatOfPlayer(state, env.evalCtx, step.player ?? "you", env.ctx.events);
    const cost = step.cost ?? {};
    // 430.3: the Energy and Power may still come from runes and other Adds.
    const payment =
      isFreeCost(cost) ||
      env.ctx.rules.costPayer.canPay(state, withoutPoolParts(cost), seat, envAs(env, seat))
        ? poolPayment(state, cost, seat, sourceDomains(state, env), env.ctx.defs, env.ctx.rules)
        : null;
    if (payment === null) return { did: false };
    return {
      ask: { kind: "yesNo", yesViable: true, ...(payment.pays && { pays: payment.pays }) },
      seat,
      memo: seat as unknown as DecisionValue,
    };
  },
  resume(draft, step, answer, env, memo): StepOutcome {
    if (answer !== true) return { did: false };
    const actor = memo as Seat;
    const source = env.frame.source;
    if (source === null) return { did: false };
    const state = draft as GameState;
    if (!Object.hasOwn(state.cards, source)) return { did: false };
    const defId = state.cards[source]!.defId;
    const def = Object.hasOwn(env.ctx.defs, defId) ? env.ctx.defs[defId] : undefined;
    if (def?.effect === undefined) return { did: false };
    const cost = step.cost ?? {};
    if (!isFreeCost(cost)) {
      if (!env.ctx.rules.costPayer.canPay(state, cost, actor, envAs(env, actor))) {
        throw new IllegalIntentError(
          "cannot_pay_cost",
          "Not enough Energy or Power in the Rune Pool for this cost",
          null,
        );
      }
      env.ctx.rules.costPayer.pay(draft, cost, actor, envAs(env, actor));
    }
    pushCarriedTrigger(draft, {
      controller: actor,
      source,
      defId,
      step: def.effect,
      may: false,
      bindings: {},
      sourceType: "spell",
      ...(env.frame.eventBattlefield === undefined
        ? {}
        : { eventBattlefield: env.frame.eventBattlefield }),
    });
    return { did: true };
  },
};

export const CHAIN_STEP_HANDLERS: Readonly<Record<string, StepHandler>> = Object.freeze({
  counter: counterHandler as StepHandler,
  playAgain: playAgainHandler as StepHandler,
  newChoices: newChoicesHandler as StepHandler,
  repeatExecution: repeatExecutionHandler as StepHandler,
});
