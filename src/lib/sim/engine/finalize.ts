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

import { current, Immer, produce, type Draft } from "immer";
import { readable } from "./readable";

const produceDry = new Immer({ autoFreeze: false }).produce;
import { pushPending, turnState, type EngineRules, type NewChainItem } from "./chain";
import { costMayDependOnTargets, costModifierDependsOnTargets, deflectCosts } from "./costs";
import { frameOfItem } from "./dsl/targets";
import { askDecision, haveDistinctNames, type DecisionRequest } from "./decision-kinds";
import {
  IllegalIntentError,
  InternalEngineError,
  isIllegalIntentError,
  type IllegalIntentCode,
  type Reject,
} from "./errors";
import { payCost, spendContext } from "./runes";
import { recordSpent } from "./turn-counters";
import { canonicalPayment, decisionPayment } from "./payment";
import { activatePayWith } from "./rune-abilities";
import {
  cardInstanceId,
  type CardDefinitionMap,
  CardInstanceId,
  ChainItem,
  ChainItemId,
  Cost,
  DecisionValue,
  Domain,
  GameEvent,
  GameState,
  ResourceUse,
  Seat,
} from "./types";

/**
 * A choice step 2 needs from a player: `key` names it among the play's
 * choices (`target:<bind>`), `request` is the decision to ask.
 */
export interface AwaitedChoice {
  readonly key: string;
  readonly seat: Seat;
  readonly request: DecisionRequest;
}

/**
 * Asks for the choice `key`. Returns the answer given for it (the request's
 * `answers`), or the only legal one (no decision: 355.10.d.2 still makes it a
 * choice). Otherwise returns undefined and the pipeline ends awaiting it
 * (`FinalizationResult.awaiting`): the caller asks the player and plays again
 * with the answer. An answer that is not legal for `request` is rejected.
 */
export type Chooser = (
  key: string,
  seat: Seat,
  request: DecisionRequest,
) => DecisionValue | undefined;

/** What every step sees. */
export interface FinalizationEnv {
  readonly defs: CardDefinitionMap;
  readonly reject: Reject;
  /** For the hooks that read the board (`objectsMatching` needs the effect providers). */
  readonly rules?: EngineRules;
  /** Step 2: a player's choice (see `Chooser`). Set by `runFinalization`. */
  readonly choose?: Chooser;
  /** Step 2: where the hooks push their events (`targeted`, 383.4.b). Set by `runFinalization`. */
  readonly events?: GameEvent[];
  /** Pricing before targets are chosen (`legalIntents`): read "choose me" discounts as possible. */
  readonly assumeChoosesSource?: true;
  /** Objects the play could choose as targets now (pricing before the choice, 356.4). */
  readonly possibleTargets?: readonly CardInstanceId[];
  /** Step 2: an optional cost choice was left for later (an earlier choice awaits). */
  readonly markPendingCostChoice?: () => void;
  /** Step 2: whether a choice is already awaiting the player in this run. */
  readonly hasAwaitingChoice?: () => boolean;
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
  /** Step 4: what the cost is paid for, for resources restricted by use (430.3). */
  readonly spendUse?: ResourceUse;
  /**
   * Step 4: pays what the pool lacks before the cost is debited (357.1.a:
   * Add abilities, which need no Priority, 430.3). Returns their events.
   */
  readonly prepay?: (draft: Draft<GameState>, cost: Cost) => GameEvent[];
  /** Step 2: the subject's own choices, before the hooks'. */
  readonly choose?: ChooseHook;
  /** Payment confirmations after modes and targets establish the complete cost. */
  readonly confirmCosts?: ChooseHook;
  /**
   * Step 4: the player activates the canonical rune Add payment for what the
   * pool lacks, as on an ordinary `playCard` (`payWith`). Used by a card
   * played by an effect, where there is no `playCard` intent to carry it.
   * The value is the timing before the card went on the chain.
   */
  readonly autoPay?: import("./play").PlayTiming;
  /** Step 2: the answers already given to the play's choices, by key (`AwaitedChoice.key`). */
  readonly answers?: Readonly<Record<string, DecisionValue>>;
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
  /** What the choices (`targeted`) and paying (Add abilities activated) produced, in order. */
  readonly events: GameEvent[];
  /**
   * The first choice that needs a player's decision, when one does. Every
   * other step ran (a play that would fail fails now), but the play is not
   * done: the caller must discard this run, ask for the choice and play again
   * with the answer in `answers`.
   */
  readonly awaiting?: AwaitedChoice;
  /** An optional choice that can change the total was left undecided (an earlier answer awaits). */
  readonly costChoicePending?: true;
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
  request.confirmCosts?.(draft, itemOn(draft, id), env);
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
  const events = [...(request.prepay?.(draft, cost) ?? [])];
  const context = spendContext(draft as GameState, request.spendUse ?? { kind: "other" });
  if (request.autoPay !== undefined) {
    const payWith = canonicalPayment(
      draft as GameState,
      seat,
      cost,
      env.defs,
      request.domains ?? [],
      context,
    );
    if (payWith === null) {
      return env.reject(
        "cannot_pay_cost",
        `Not enough Energy and Power to pay ${cost.energy} Energy${cost.power.length > 0 ? ` and ${cost.power.length} Power` : ""}`,
      );
    }
    if (env.rules === undefined) throw new InternalEngineError("autoPay needs the rules");
    events.push(
      ...activatePayWith(draft, seat, payWith, request.autoPay, {
        defs: env.defs,
        rules: env.rules,
        reject: env.reject,
      }),
    );
  }
  const pool = draft.runePools[seat] as GameState["runePools"][Seat];
  const paid = payCost(pool, cost, request.domains ?? [], { context });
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
  baseEnv: FinalizationEnv,
): FinalizationResult {
  let awaiting: AwaitedChoice | undefined;
  let costChoicePending = false;
  const choiceEvents: GameEvent[] = [];
  const env: FinalizationEnv = {
    ...baseEnv,
    events: choiceEvents,
    markPendingCostChoice: () => {
      costChoicePending = true;
    },
    hasAwaitingChoice: () => awaiting !== undefined,
    choose: (key, seat, choice) => {
      const given = request.answers?.[key];
      if (given !== undefined) {
        if (!answers(choice, given, draft as GameState, baseEnv.defs)) {
          const code =
            choice.kind === "chooseMode" ||
            choice.kind === "yesNo" ||
            choice.kind === "chooseCostComponent"
              ? "invalid_intent"
              : "invalid_target";
          return baseEnv.reject(code, `Not a legal choice for ${key}`);
        }
        return given;
      }
      const sole = soleChoice(choice);
      if (sole !== undefined) return sole;
      awaiting ??= { key, seat, request: choice };
      return undefined;
    },
  };
  const itemId = putOnChain(draft, request.item);
  makeChoices(draft, itemId, request, hooks, env);
  const cost = totalCostOf(
    draft as GameState,
    itemOn(draft, itemId) as ChainItem,
    request.baseCost,
    hooks,
    env,
  );
  // A choice still awaited that can change the total cost (a cost component,
  // or a target a "choose me" discount reads) is paid once it is answered; the
  // trial run is discarded anyway. Other awaits keep rejecting an unpayable
  // play before the first question (358.5).
  const affectsCost =
    awaiting !== undefined &&
    (costChoicePending ||
      awaiting.key.startsWith("cost:component:") ||
      awaiting.key.startsWith("addcost:") ||
      awaiting.key.startsWith("optionalcost:") ||
      // A "yes" that pays (an optional additional cost, maybe with a discount
      // like Seraphine's) is viable on its own, so the unpayable base cost
      // is rejected only if the answer is "no".
      (awaiting.key.startsWith("optional:") &&
        awaiting.request.kind === "yesNo" &&
        awaiting.request.pays !== undefined) ||
      ((awaiting.key.startsWith("target:") || awaiting.key.startsWith("destination:")) &&
        costModifierDependsOnTargets(
          draft as GameState,
          itemOn(draft, itemId) as ChainItem,
          baseEnv.defs,
          baseEnv.rules?.effectProviders,
        )));
  const events = affectsCost ? [] : payTotal(draft, request.item.controller, cost, request, env);
  if (!affectsCost) {
    const paidItem = itemOn(draft, itemId);
    const defId =
      paidItem.kind === "card"
        ? draft.cards[paidItem.sourceId!]?.defId
        : (paidItem.payload as { readonly defId?: string }).defId;
    const def =
      defId !== undefined && Object.hasOwn(baseEnv.defs, defId) ? baseEnv.defs[defId] : undefined;
    recordSpent(
      draft,
      request.item.controller,
      { energy: cost.energy, power: cost.power.length },
      paidItem.kind === "card" && def?.type === "spell",
    );
  }
  // A choice still awaited (a target, an optional cost) is answered by playing
  // again: the post-choice legality check runs then, not on this discarded trial.
  if (awaiting === undefined) checkLegality(draft, itemId, request, env);
  itemOn(draft, itemId).paidCost = { energy: cost.energy, power: [...cost.power] };
  const item = structuredItem(itemOn(draft, itemId));
  return {
    itemId,
    item,
    cost,
    events: [...choiceEvents, ...events],
    ...(awaiting === undefined ? {} : { awaiting }),
    ...(costChoicePending ? { costChoicePending: true as const } : {}),
  };
}

/** The answer the engine makes on its own for `request`, if only one is legal. */
function soleChoice(request: DecisionRequest): DecisionValue | undefined {
  if (request.kind === "chooseMode") {
    const exact = request.min === undefined && !request.repeat;
    return exact && request.pick === request.modes.length ? [...request.modes] : undefined;
  }
  if (request.kind === "chooseName") {
    const options = request.options ?? [];
    return options.length === 1 ? options[0] : undefined;
  }
  // 355.4: the only destination is still a choice, made without a question.
  if (request.kind === "chooseLocation" && request.move === true) {
    return request.options.length === 1 ? request.options[0] : undefined;
  }
  if (request.kind !== "chooseObjects") return undefined;
  if (request.max === 0) return [];
  return request.min === request.options.length ? [...request.options] : undefined;
}

/**
 * Whether `value` is a legal answer to `request` (step 2 asks `chooseObjects`,
 * `chooseMode` and, for the optional keywords, `yesNo`).
 */
function answers(
  request: DecisionRequest,
  value: DecisionValue,
  state: GameState,
  defs: CardDefinitionMap,
): boolean {
  if (request.kind === "yesNo") return value === false || (value === true && request.yesViable);
  if (request.kind === "chooseCostComponent") return value === "Energy" || value === "Power";
  if (request.kind === "chooseLocation") {
    return typeof value === "string" && request.options.includes(value);
  }
  if (request.kind === "chooseNumber") {
    return (
      typeof value === "number" &&
      Number.isInteger(value) &&
      value >= request.min &&
      value <= request.max
    );
  }
  if (request.kind === "chooseName") {
    if (typeof value !== "string") return false;
    const options = request.options ?? [];
    return options.length > 0 ? options.includes(value) : value.trim().length > 0;
  }
  if (!Array.isArray(value)) return false;
  const ids = value as unknown[];
  const strings = ids.every((id) => typeof id === "string");
  if (request.kind === "chooseMode") {
    const min = request.min ?? request.pick;
    return (
      strings &&
      ids.length >= min &&
      ids.length <= request.pick &&
      (request.repeat === true || new Set(ids).size === ids.length) &&
      ids.every((id) => request.modes.includes(id as string))
    );
  }
  if (request.kind !== "chooseObjects") return false;
  const withinMight =
    request.totalMight === undefined ||
    (ids as string[]).reduce((sum, id) => {
      const index = request.options.indexOf(id);
      return sum + (index < 0 ? 0 : (request.totalMight!.mights[index] ?? 0));
    }, 0) <= request.totalMight.max;
  return (
    strings &&
    ids.length >= request.min &&
    ids.length <= request.max &&
    new Set(ids).size === ids.length &&
    ids.every((id) => request.options.includes(id as string)) &&
    withinMight &&
    // [Show Off], 832.1.c: "with different names".
    (request.distinctNames !== true || haveDistinctNames(state, defs, ids as string[]))
  );
}

/** Every combination of `size` items of `items`, in index order. */
function* combinationsOf<T>(items: readonly T[], size: number): Generator<T[]> {
  const pick: T[] = [];
  function* walk(start: number): Generator<T[]> {
    if (pick.length === size) {
      yield [...pick];
      return;
    }
    for (let i = start; i <= items.length - (size - pick.length); i += 1) {
      pick.push(items[i]!);
      yield* walk(i + 1);
      pick.pop();
    }
  }
  yield* walk(0);
}

/** Every multiset of `size` items of `items`, in index order. */
function* multisetsOf<T>(items: readonly T[], size: number): Generator<T[]> {
  const pick: T[] = [];
  function* walk(start: number): Generator<T[]> {
    if (pick.length === size) {
      yield [...pick];
      return;
    }
    for (let i = start; i < items.length; i += 1) {
      pick.push(items[i]!);
      yield* walk(i);
      pick.pop();
    }
  }
  yield* walk(0);
}

/** The legal answers of a step-2 choice, in a cheap-first order for the feasibility search. */
function* answerValues(
  request: DecisionRequest,
  state: GameState,
  defs: CardDefinitionMap,
): Generator<DecisionValue> {
  switch (request.kind) {
    case "yesNo":
      yield false;
      if (request.yesViable) yield true;
      return;
    case "chooseCostComponent":
      yield "Energy";
      yield "Power";
      return;
    case "chooseNumber":
      for (let value = request.min; value <= request.max; value += 1) yield value;
      return;
    case "chooseName": {
      const options = request.options ?? [];
      if (options.length > 0) {
        for (const option of options) yield option;
      } else {
        yield "x";
      }
      return;
    }
    case "chooseObjects": {
      const options = request.options;
      const max = Math.min(request.max, options.length);
      const limit = request.totalMight;
      const distinctNames = request.distinctNames === true;
      for (let size = Math.max(0, request.min); size <= max; size += 1) {
        if (size === 0) {
          yield [];
          continue;
        }
        function* walk(start: number, pick: string[], sum: number): Generator<DecisionValue> {
          if (pick.length === size) {
            if (distinctNames && !haveDistinctNames(state, defs, pick)) return;
            yield [...pick];
            return;
          }
          for (let i = start; i <= options.length - (size - pick.length); i += 1) {
            const might = limit?.mights[i] ?? 0;
            if (limit !== undefined && might >= 0 && sum + might > limit.max) continue;
            pick.push(options[i]!);
            yield* walk(i + 1, pick, sum + might);
            pick.pop();
          }
        }
        yield* walk(0, [], 0);
      }
      return;
    }
    case "chooseMode": {
      const modes = request.modes;
      const min = request.min ?? request.pick;
      const max = request.repeat === true ? request.pick : Math.min(request.pick, modes.length);
      for (let size = min; size <= max; size += 1) {
        if (size === 0) {
          yield [];
          continue;
        }
        const picks =
          request.repeat === true ? multisetsOf(modes, size) : combinationsOf(modes, size);
        for (const pick of picks) yield [...pick];
      }
      return;
    }
    case "orderItems":
      yield [...request.items];
      return;
    case "distribute":
      yield [];
      return;
    case "chooseLocation":
    case "chooseOption":
      for (const option of request.options) yield option;
      return;
    case "choosePlayer":
      for (const seat of request.options) yield seat;
      return;
    case "chooseTopOrBottom":
      yield "Top";
      yield "Bottom";
      return;
  }
}

interface CompletionFailure {
  readonly code: IllegalIntentCode;
  readonly message: string;
}

type CompletionOutcome =
  { readonly ok: true } | { readonly ok: false; readonly failure?: CompletionFailure };

/**
 * Whether there is at least one answer to every awaited choice of `request`
 * that lets `runFinalization` finish and pay (355–358). A play whose targets
 * all make its cost unpayable (Deflect, "choose me" modifiers) has none.
 */
function findCompletion(
  state: GameState,
  request: FinalizationRequest,
  hooks: FinalizationHooks,
  env: FinalizationEnv & { readonly rules: EngineRules },
): CompletionOutcome {
  const failure: { current?: CompletionFailure } = {};
  const reject: Reject = (code, message) => {
    failure.current = { code, message };
    throw new IllegalIntentError(code, message, null);
  };
  let result: FinalizationResult | undefined;
  const run = () =>
    produce(state, (copy) => {
      result = runFinalization(copy, request, hooks, {
        ...env,
        events: undefined,
        choose: undefined,
        reject,
      });
    });
  try {
    const previewReplacements = env.rules.replacementRuntime?.preview;
    if (previewReplacements) previewReplacements(run);
    else run();
  } catch (error) {
    if (isIllegalIntentError(error)) {
      return { ok: false, ...(failure.current === undefined ? {} : { failure: failure.current }) };
    }
    throw error;
  }
  const awaiting = result!.awaiting;
  if (awaiting === undefined) return { ok: true };
  let branchFailure: CompletionFailure | undefined;
  for (const answer of answerValues(awaiting.request, state, env.defs)) {
    const outcome = completeWith(state, request, hooks, env, awaiting, answer);
    if (outcome.ok) return outcome;
    branchFailure ??= outcome.failure;
  }
  return { ok: false, ...(branchFailure === undefined ? {} : { failure: branchFailure }) };
}

/** `findCompletion` with `answer` given to the awaited choice. */
function completeWith(
  state: GameState,
  request: FinalizationRequest,
  hooks: FinalizationHooks,
  env: FinalizationEnv & { readonly rules: EngineRules },
  awaiting: AwaitedChoice,
  answer: DecisionValue,
): CompletionOutcome {
  let branchState = state;
  if (answer === true && awaiting.request.kind === "yesNo" && awaiting.request.pays !== undefined) {
    // A "yes" that pays activates its Add abilities before resuming
    // (`decide`, 430.3): the trial must start with those resources in the
    // pool, as the real answer does.
    const pays = awaiting.request.pays;
    const payWith = decisionPayment(
      state,
      awaiting.seat,
      pays.cost,
      env.defs,
      pays.domains,
      env.rules,
      spendContext(state, pays.use ?? { kind: "other" }),
    );
    if (payWith === null) return { ok: false };
    const failure: { current?: CompletionFailure } = {};
    const reject: Reject = (code, message) => {
      failure.current = { code, message };
      throw new IllegalIntentError(code, message, null);
    };
    try {
      branchState = produce(state, (copy) => {
        const { showdown, open } = turnState(copy as GameState);
        activatePayWith(
          copy,
          awaiting.seat,
          payWith,
          {
            showdown,
            open,
            ownTurn: copy.turn.turnPlayer === awaiting.seat,
            main: copy.turn.phase === "main",
          },
          { defs: env.defs, rules: env.rules, reject },
        );
      });
    } catch (error) {
      if (!isIllegalIntentError(error)) throw error;
      return { ok: false, ...(failure.current === undefined ? {} : { failure: failure.current }) };
    }
  }
  return findCompletion(
    branchState,
    { ...request, answers: { ...request.answers, [awaiting.key]: answer } },
    hooks,
    env,
  );
}

/**
 * 809.1.d: what is asked only offers what the play can be finished with: a
 * target whose [Deflect] cannot be paid on top of the other choices is not an
 * option, and a [Repeat] none of whose choices can be paid is a "no".
 */
function offerable(
  state: GameState,
  request: FinalizationRequest,
  hooks: FinalizationHooks,
  env: FinalizationEnv & { readonly rules: EngineRules },
  awaiting: AwaitedChoice,
  trial: { readonly state: GameState; readonly item: ChainItem },
): DecisionRequest {
  const asked = awaiting.request;
  const warded = (id: string) =>
    deflectCosts(
      trial.state,
      {
        ...trial.item,
        frame: { ...frameOfItem(trial.item), targets: { probe: [cardInstanceId(id)] } },
      },
      { defs: env.defs, providers: env.rules.effectProviders },
    ).length > 0;
  const completes = (answer: DecisionValue) =>
    completeWith(state, request, hooks, env, awaiting, answer).ok;
  // Só em cartas com [Repeat] (#1407): nas demais, a opção impagável continua
  // oferecida e recusada ao ser escolhida (#650).
  const { sourceId } = trial.item;
  const card = sourceId === undefined ? undefined : trial.state.cards[sourceId];
  const repeats =
    (asked.kind === "chooseObjects" && (asked.execution ?? 1) > 1) ||
    (card !== undefined &&
      env.defs[card.defId]?.keywords?.some((keyword) => keyword.id === "repeat") === true);
  if (asked.kind === "chooseObjects" && asked.target === true && asked.min <= 1 && repeats) {
    const options = asked.options.filter((id) => !warded(id) || completes([id]));
    return { ...asked, options, max: Math.min(asked.max, options.length) };
  }
  if (asked.kind === "yesNo" && asked.keyword === "repeat" && !completes(true)) {
    return { ...asked, yesViable: false };
  }
  return asked;
}

/** A plain copy of the item, safe to keep after the draft changes. */
function structuredItem(item: Draft<ChainItem>): ChainItem {
  return JSON.parse(JSON.stringify(item)) as ChainItem;
}

/**
 * A choice of objects or of a Move destination names the card being played by
 * its id before the play: the card is not on the chain yet (the play was asked
 * on a copy that is dropped).
 */
function namingSource(request: DecisionRequest, source: CardInstanceId | undefined) {
  if (source === undefined) return request;
  const named =
    request.kind === "chooseObjects" ||
    (request.kind === "chooseLocation" && request.move === true);
  return named ? { ...request, source } : request;
}

/** What `finalizeOrAsk` came to: the play done, or a choice asked and nothing else changed. */
export type FinalizeOrAsk = { readonly done: FinalizationResult } | { readonly asked: GameEvent[] };

/**
 * Steps 1–5 for a play whose choices may need the player (`mayAsk`: it has
 * targets). Those run first on a copy of the state, which is dropped: when a
 * choice is awaited, it is asked as a decision (continuation `continuation`,
 * with `saved(key)` as its data) and the state is otherwise left as it was
 * (358.5), so the caller plays again with each answer. Otherwise, or without
 * `mayAsk`, the steps run on the draft.
 */
export function finalizeOrAsk(
  draft: Draft<GameState>,
  request: FinalizationRequest,
  hooks: FinalizationHooks,
  env: FinalizationEnv & { readonly rules: EngineRules },
  mayAsk: boolean,
  ask: {
    readonly continuation: string;
    /** `given`: answers the engine added on its own (nothing left to offer). */
    readonly saved: (key: string, given: Readonly<Record<string, DecisionValue>>) => DecisionValue;
  },
): FinalizeOrAsk {
  if (mayAsk && env.rules.dryCheck === true) {
    // #1313: no caminho `dry` o estado é descartado depois do veredito. Roda a
    // finalização uma vez no draft (sem prévia em cópia); se ela espera uma
    // escolha, valida o pedido numa cópia limpa do estado de entrada.
    const baseState = readable(draft as Draft<GameState>) as GameState;
    let trial: FinalizationResult | undefined;
    const runTrial = () => {
      trial = runFinalization(draft, request, hooks, env);
    };
    const previewReplacements = env.rules.replacementRuntime?.preview;
    if (previewReplacements) previewReplacements(runTrial);
    else runTrial();
    const awaiting = trial!.awaiting;
    if (awaiting !== undefined) {
      const trialState = readable(draft as Draft<GameState>) as GameState;
      if (
        trial!.costChoicePending === true ||
        costMayDependOnTargets(trialState, trial!.item, env.defs, env.rules.effectProviders)
      ) {
        const completion = findCompletion(baseState, request, hooks, env);
        if (!completion.ok) {
          env.reject(
            completion.failure?.code ?? "cannot_pay_cost",
            completion.failure?.message ?? "No legal way to pay for this play",
          );
        }
      }
      const asked: GameEvent[] = [];
      const source = request.item.sourceId;
      produceDry(baseState, (copy) => {
        askDecision(
          copy,
          awaiting.seat,
          namingSource(awaiting.request, source),
          ask.continuation,
          ask.saved(awaiting.key, {}),
          { defs: env.defs, rules: env.rules, events: asked },
        );
      });
      return { asked };
    }
    return { done: trial! };
  }
  if (mayAsk) {
    const baseState = current(draft) as GameState;
    // 809.1.d: a choice with nothing payable left to offer is answered empty.
    const given: Record<string, DecisionValue> = {};
    let asking = request;
    for (;;) {
      let trial: FinalizationResult | undefined;
      let trialState: GameState | undefined;
      const preview = () =>
        produce(baseState, (copy) => {
          trial = runFinalization(copy, asking, hooks, env);
          trialState = current(copy) as GameState;
        });
      const previewReplacements = env.rules.replacementRuntime?.preview;
      if (previewReplacements) previewReplacements(preview);
      else preview();
      const awaiting = trial!.awaiting;
      if (awaiting !== undefined) {
        // #650: an awaited choice whose answers can change the cost (Deflect,
        // "choose me" modifiers) is only asked when at least one full sequence
        // of answers is legal and payable; otherwise the play is rejected now.
        let offered = awaiting.request;
        if (
          trial!.costChoicePending === true ||
          costMayDependOnTargets(
            trialState ?? baseState,
            trial!.item,
            env.defs,
            env.rules.effectProviders,
          )
        ) {
          const completion = findCompletion(baseState, asking, hooks, env);
          if (!completion.ok) {
            env.reject(
              completion.failure?.code ?? "cannot_pay_cost",
              completion.failure?.message ?? "No legal way to pay for this play",
            );
          }
          offered = offerable(baseState, asking, hooks, env, awaiting, {
            state: trialState ?? baseState,
            item: trial!.item,
          });
        }
        if (offered.kind === "chooseObjects" && offered.options.length === 0) {
          given[awaiting.key] = [];
          asking = { ...asking, answers: { ...asking.answers, [awaiting.key]: [] } };
          continue;
        }
        const asked: GameEvent[] = [];
        // #639: the choice names the card being played, which is not on the Chain yet.
        askDecision(
          draft,
          awaiting.seat,
          namingSource(offered, request.item.sourceId),
          ask.continuation,
          ask.saved(awaiting.key, given),
          { defs: env.defs, rules: env.rules, events: asked },
        );
        return { asked };
      }
      return { done: runFinalization(draft, asking, hooks, env) };
    }
  }
  const done = runFinalization(draft, request, hooks, env);
  if (done.awaiting !== undefined) {
    throw new InternalEngineError(`Choice ${done.awaiting.key} awaited outside a trial run`);
  }
  return { done };
}
