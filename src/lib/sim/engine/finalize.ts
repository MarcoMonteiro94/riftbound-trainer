/**
 * The finalization pipeline: the steps of playing a card (354–358) and of
 * playing an ability (400, 402–406), one function each, shared by both kinds
 * of Chain Item.
 *
 * `runFinalization` walks them in order: put the item on the chain as Pending
 * (354, 401), make the choices (355, 402), work out the total cost (356, 403),
 * pay it (357, 404) and check that the play is legal (358, 405). The last
 * step, finalizing (359, 401.1, 406), belongs to the chain: FEPR finalizes the
 * Pending item through its handler (`chain.ts`).
 *
 * Steps 2 and 3 are pluggable. What the subject itself needs (a unit's
 * Location) comes with the `FinalizationRequest`; the rules may add
 * `chooseHooks` (targets, modes: 355.3–355.14) and `costHooks` (cost
 * modifiers: 356.1–356.5) through `EngineRules.finalization`. The default
 * rules register none.
 *
 * Any rejection throws inside `applyIntent`'s `produce`, so everything the
 * steps did, Add abilities activated while paying included, is undone as if
 * it never happened (358.5).
 */

import type { Draft } from "immer";
import { pushPending, type NewChainItem } from "./chain";
import { isIllegalIntentError, type Reject } from "./errors";
import { payCost } from "./runes";
import type {
  CardDefinitionMap,
  ChainItem,
  ChainItemId,
  Cost,
  Domain,
  GameEvent,
  GameState,
  Seat,
} from "./types";

/** What every step sees. */
export interface FinalizationEnv {
  readonly defs: CardDefinitionMap;
  readonly reject: Reject;
}

/**
 * Step 2 (355, 402): a choice made while playing. It may write the choice
 * into the item (its payload or, for an ability, its frame) and rejects a
 * choice that cannot be made.
 */
export type ChooseHook = (
  draft: Draft<GameState>,
  item: Draft<ChainItem>,
  env: FinalizationEnv,
) => void;

/**
 * Step 3 (356, 403): returns the cost after this hook's modifier. Hooks run in
 * order, each on the previous result; the total never goes below 0 (356.6).
 */
export type CostHook = (
  state: GameState,
  item: ChainItem,
  cost: Cost,
  env: FinalizationEnv,
) => Cost;

/** The pluggable steps, in `EngineRules.finalization`. */
export interface FinalizationHooks {
  readonly chooseHooks: readonly ChooseHook[];
  readonly costHooks: readonly CostHook[];
}

/** No hooks: the base cost, and only the subject's own choices. */
export const NO_FINALIZATION_HOOKS: FinalizationHooks = Object.freeze({
  chooseHooks: Object.freeze([]),
  costHooks: Object.freeze([]),
});

/** One play of a card or ability, as its caller describes it. */
export interface FinalizationRequest {
  /** Step 1: the item to put on the chain. */
  readonly item: NewChainItem;
  /** Step 3: the cost before modifiers (the printed cost, 356.1). */
  readonly baseCost: Cost;
  /** Step 4: the domains a [C] symbol of the cost is paid with (135.2.e.6). */
  readonly domains?: readonly Domain[];
  /**
   * Step 4: pays what the pool lacks before the cost is debited (357.1.a:
   * Add abilities, which need no Priority, 430.3). Returns their events.
   */
  readonly prepay?: (draft: Draft<GameState>) => GameEvent[];
  /** Step 2: the subject's own choices, before the hooks'. */
  readonly choose?: ChooseHook;
  /** Step 5: the subject's own legality check, after paying (358). */
  readonly checkLegal?: (
    draft: Draft<GameState>,
    item: Draft<ChainItem>,
    env: FinalizationEnv,
  ) => void;
}

export interface FinalizationResult {
  readonly itemId: ChainItemId;
  /** The Pending item as it stands after step 5. */
  readonly item: ChainItem;
  readonly cost: Cost;
  /** What paying produced (Add abilities activated). */
  readonly events: GameEvent[];
}

/** The item `id` on the chain, as a draft. */
function itemOn(draft: Draft<GameState>, id: ChainItemId): Draft<ChainItem> {
  return draft.chain.items.find((candidate) => candidate.id === id)!;
}

/** 354, 401: the item goes on the chain as Pending, which closes the state. */
export function putOnChain(draft: Draft<GameState>, item: NewChainItem): ChainItemId {
  return pushPending(draft, item);
}

/** 355, 402: the subject's own choices, then every `chooseHook` in order. */
export function makeChoices(
  draft: Draft<GameState>,
  id: ChainItemId,
  request: FinalizationRequest,
  hooks: FinalizationHooks,
  env: FinalizationEnv,
): void {
  request.choose?.(draft, itemOn(draft, id), env);
  for (const hook of hooks.chooseHooks) hook(draft, itemOn(draft, id), env);
}

/** 356, 403: the base cost through every `costHook`, never below 0 (356.6). */
export function totalCostOf(
  state: GameState,
  item: ChainItem,
  baseCost: Cost,
  hooks: FinalizationHooks,
  env: FinalizationEnv,
): Cost {
  let cost: Cost = { energy: baseCost.energy, power: [...baseCost.power] };
  for (const hook of hooks.costHooks) cost = hook(state, item, cost, env);
  return { energy: Math.max(0, cost.energy), power: [...cost.power] };
}

/**
 * 357, 404: run `prepay`, then debit the cost from `seat`'s pool, reading
 * [C] against `request.domains` (135.2.e.6). What was added and not spent
 * stays in the pool (166.3).
 */
export function payTotal(
  draft: Draft<GameState>,
  seat: Seat,
  cost: Cost,
  request: FinalizationRequest,
  env: FinalizationEnv,
): GameEvent[] {
  const events = request.prepay?.(draft) ?? [];
  const pool = draft.runePools[seat] as GameState["runePools"][Seat];
  const paid = payCost(pool, cost, request.domains ?? []);
  if (isIllegalIntentError(paid)) return env.reject(paid.code, paid.message);
  draft.runePools[seat] = paid;
  return events;
}

/**
 * 358, 405: the play is legal. Failing throws, which undoes every step
 * (358.5).
 */
export function checkLegality(
  draft: Draft<GameState>,
  id: ChainItemId,
  request: FinalizationRequest,
  env: FinalizationEnv,
): void {
  request.checkLegal?.(draft, itemOn(draft, id), env);
}

/**
 * Steps 1–5 of playing `request.item` (354–358, 401–405). The item is left
 * Pending; FEPR finalizes it (359, 406) right after the intent.
 */
export function runFinalization(
  draft: Draft<GameState>,
  request: FinalizationRequest,
  hooks: FinalizationHooks,
  env: FinalizationEnv,
): FinalizationResult {
  const itemId = putOnChain(draft, request.item);
  makeChoices(draft, itemId, request, hooks, env);
  const cost = totalCostOf(
    draft as GameState,
    itemOn(draft, itemId) as ChainItem,
    request.baseCost,
    hooks,
    env,
  );
  const events = payTotal(draft, request.item.controller, cost, request, env);
  checkLegality(draft, itemId, request, env);
  const item = structuredItem(itemOn(draft, itemId));
  return { itemId, item, cost, events };
}

/** A plain copy of the item, safe to keep after the draft changes. */
function structuredItem(item: Draft<ChainItem>): ChainItem {
  return JSON.parse(JSON.stringify(item)) as ChainItem;
}
