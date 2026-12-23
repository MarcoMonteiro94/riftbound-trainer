/**
 * Targets (355.6–355.17, 402–403, 359.3.e, 756–758): the `choose` and
 * `split` steps of a script, their choice while the spell or ability is
 * played, and their revalidation when it resolves. Cards and abilities share
 * the code (403.2).
 *
 * - **AST.** `choose { filter, count, bind }` names objects the controller
 *   chooses (355.7): `count` is `{ exact: n }`, `{ upTo: n }` or `"anyNumber"`
 *   (355.13). `split { filter, total, upTo?, bind }` chooses the targets an
 *   amount is divided among (355.14): at most `total` of them (355.14.c).
 *   Both are steps: the later steps read the targets as `{ bound: bind }`.
 * - **Step 2 of playing** (`chooseTargets`, a `ChooseHook` in
 *   `EngineRules.finalization`): for every `choose`/`split` of the effect,
 *   the legal options (355.9: matching the filter, not untargetable, not
 *   the spell itself) are offered as a `chooseObjects` decision through the
 *   pipeline's `choose`. Too few options reject the play with
 *   `no_legal_targets` (355.8, 403.3): nothing persists (358.5). One legal
 *   answer is taken without a decision, but it is still a choice
 *   (355.10.d.2): it is recorded and `targeted` is emitted (383.4.b). The
 *   targets go to the item's frame (`ExecutorFrame.targets`).
 * - **Triggered abilities** choose when they are finalized
 *   (`finalizeTriggerTargets`, 403.2): with too few options the item leaves
 *   the chain, which is not a counter (403.4, 403.4.a). A target with
 *   [Deflect] is only offered if it can be paid for, and the Power is paid
 *   before the item is finalized (809.1.c–d, 405; declining removes it).
 * - **Resolution** (`revalidateTargets`, 359.3.e): a target that no longer
 *   matches, became untargetable (758.1) or changed zones (a new object, 124,
 *   359.3.e.4) is dropped; a target set with nothing left is `invalid`, and
 *   the executor skips the actions that read it (359.3.e.7–359.3.e.8). The
 *   `choose` step then binds what is left; `split` asks how to divide its
 *   amount among them (`distribute`, at least 1 each: 355.14.e–355.14.g).
 */

import type { Draft } from "immer";
import { removeFromChain, type ChainContext, type EngineRules } from "../chain";
import { deflectPowerOf } from "../costs";
import { bonusDamageOf } from "../damage";
import { askDecision, type DecisionContinuation, type DecisionRequest } from "../decision-kinds";
import type { ResumeContext } from "../decisions";
import { IllegalIntentError, InternalEngineError, isIllegalIntentError } from "../errors";
import type { ChooseHook, FinalizationEnv } from "../finalize";
import {
  cardInstanceId,
  type CardDefinitionMap,
  type CardInstanceId,
  type ChainItem,
  type ChainItemId,
  type DecisionValue,
  type GameEvent,
  type GameState,
  type Location,
  type PowerSymbol,
  type Seat,
} from "../types";
import { canonicalPayment } from "../payment";
import { locationOf } from "../query";
import {
  destinationChoiceKey,
  NO_DESTINATION,
  pendingDestinations,
  recordDestination,
} from "./destinations";
import { withinHiddenBattlefield } from "./hidden-restriction";
import { locateCard } from "../zones";
import { payCost, spendContext } from "../runes";
import { recordSpent } from "../turn-counters";
import type { Amount, FixedAmount } from "./amount";
import type { Ability } from "./ability";
import type { ChooserExpr, Condition, PlayerExpr, SeatOrder } from "./condition";
import {
  chooserSeats,
  evaluateAmount,
  evaluateCondition,
  matchesFilter,
  mightOfObject,
  objectsMatching,
  isUntargetable,
  seatOfPlayer,
  type EvalContext,
} from "./evaluate";
import type { ObjectFilter } from "./filter";
import type { ExecutorFrame, StepEnv, StepHandler, StepOutcome } from "./interpreter";
import type { IfStep, Step } from "./step";

/* ---------------------------------------------------------------- */
/*  AST                                                             */
/* ---------------------------------------------------------------- */

/** How many targets a `choose` takes: exactly n, up to n (355.13) or any number. */
export type TargetCount = { readonly exact: number } | { readonly upTo: number } | "anyNumber";

/** "Choose …", "kill a unit", "stun up to 2 enemy units": objects chosen as targets (355.7). */
export interface ChooseStep {
  readonly kind: "choose";
  readonly filter: ObjectFilter;
  readonly count: TargetCount;
  readonly bind: string;
  /** Only chooses a target when this holds as the play is made (e.g. `paidAdditional`). */
  readonly condition?: Condition;
  /**
   * "… with total Might N or less": the chosen objects' Might must add up to
   * at most this amount (read when the choice is made).
   */
  readonly maxTotalMight?: Amount;
  /**
   * `"resolution"`: the choice is made while resolving, not as a target when
   * the spell or ability is played ("Each player chooses a unit they
   * control", "Each player kills one of their gear"). Without it the targets
   * are chosen while playing/finalizing (355.6–355.14).
   */
  readonly when?: "resolution";
  /** Who makes a resolution choice: relative player or `"each"` (all seats in order). */
  readonly chooser?: ChooserExpr;
  /** Explicit seat order when `chooser` is `"each"` (default: Turn Player first). */
  readonly order?: SeatOrder;
  /**
   * Only offers Equipment whose Equip cost can be paid through Weaponmaster
   * (821.1.c) for the source unit: with nothing payable the choice is skipped
   * instead of offered (#787).
   */
  readonly payableEquip?: true;
}

/**
 * A resolution-time choice between options named by the script (not objects):
 * "Each other player chooses Cards or Runes". The chosen option binds as a
 * string, read by `{ boundIs }`.
 */
export interface ChooseOptionStep {
  readonly kind: "chooseOption";
  readonly options: readonly string[];
  /** Who chooses (relative to the effect's controller); the acting seat by default. */
  readonly chooser?: PlayerExpr;
  readonly bind: string;
}

/**
 * "Choose up to one enemy unit at each location": targets (355.7) chosen once
 * per Location (each Base and each battlefield) that has matching candidates,
 * as the triggered ability is finalized (403.2). All choices are bound together
 * in the order of the Locations.
 */
export interface ChooseEachLocationStep {
  readonly kind: "chooseEachLocation";
  readonly filter: ObjectFilter;
  readonly count: TargetCount;
  readonly bind: string;
  /** Who chooses (relative to the effect's controller); the acting seat by default. */
  readonly chooser?: PlayerExpr;
  /** Only chooses targets when this holds as the choice is made. */
  readonly condition?: Condition;
}

/**
 * "Deal `total` split among (up to `upTo`) …" (355.14): the targets are chosen
 * when it is played, at most `total` (355.14.c); the division is chosen when
 * it resolves (355.14.e), at least 1 each (355.14.g).
 */
export interface SplitStep {
  readonly kind: "split";
  readonly filter: ObjectFilter;
  /** "Deal `total`…": a fixed number or a dynamic amount read when the total is needed. */
  readonly total: FixedAmount;
  readonly upTo?: number;
  readonly bind: string;
  /** Only chooses targets when this holds as the play is made. */
  readonly condition?: Condition;
}

export type TargetSpec = ChooseStep | SplitStep | ChooseEachLocationStep;

declare module "./step" {
  interface StepKinds {
    choose: ChooseStep;
    chooseOption: ChooseOptionStep;
    chooseEachLocation: ChooseEachLocationStep;
    split: SplitStep;
  }
}

/** The key of a target choice among a play's choices (`FinalizationRequest.answers`). */
export function targetChoiceKey(bind: string): string {
  return `target:${bind}`;
}

/* ---------------------------------------------------------------- */
/*  Reading the effect                                              */
/* ---------------------------------------------------------------- */

/**
 * Whether an `if`'s condition can be decided now (as the play or trigger is
 * finalized) and its value: `undefined` when it reads a binding that only a
 * resolution step creates (a discard, a sacrifice), so neither branch is a
 * target chosen now (#1176: the branch's choices happen while resolving).
 */
export function ifAtPlay(state: GameState, step: IfStep, ctx: EvalContext): boolean | undefined {
  if (![...boundNames(step.condition)].every((name) => Object.hasOwn(ctx.bindings, name))) {
    return undefined;
  }
  try {
    return evaluateCondition(state, step.condition, ctx);
  } catch (error) {
    if (error instanceof InternalEngineError) return undefined;
    throw error;
  }
}

/**
 * The target specs of `program`, in order. Not those of a Reflexive or
 * Delayed Trigger it creates (355.5.b: they choose when they are put on the
 * chain); of a `chooseMode`, only the chosen `modes` (chosen before the
 * targets, `modes.ts`). An `if` whose condition `ifBranch` can decide is
 * walked only on its taken branch; one whose condition reads a resolution
 * binding (or with no `ifBranch`) leaves its choices for resolution (#1176).
 */
export function targetSpecsOf(
  program: Step | undefined,
  modes: readonly number[] = [],
  accept?: (spec: TargetSpec) => boolean,
  ifBranch?: (step: IfStep) => boolean | undefined,
): TargetSpec[] {
  const out: TargetSpec[] = [];
  walkPlayed(program, modes, ifBranch, (step) => {
    if (step.kind === "choose" && step.when === "resolution") return;
    if (step.kind === "choose" || step.kind === "split" || step.kind === "chooseEachLocation") {
      if (accept === undefined || accept(step)) out.push(step);
    }
  });
  return out;
}

/**
 * The steps of `program` whose choices are made as it is played (or finalized),
 * in order: not those of a Reflexive or Delayed Trigger it creates (355.5.b),
 * only the chosen `modes` of a `chooseMode` and only the branch of an `if`
 * `ifBranch` can decide (both branches without it).
 */
export function walkPlayed(
  program: Step | undefined,
  modes: readonly number[],
  ifBranch: ((step: IfStep) => boolean | undefined) | undefined,
  visit: (step: Step) => void,
): void {
  const walk = (step: Step): void => {
    switch (step.kind) {
      case "sequence":
        step.steps.forEach(walk);
        return;
      case "if": {
        if (ifBranch === undefined) {
          walk(step.then);
          if (step.else) walk(step.else);
          return;
        }
        const branch = ifBranch(step);
        if (branch === true) walk(step.then);
        else if (branch === false && step.else) walk(step.else);
        return;
      }
      case "ifYouDid":
        walk(step.then);
        if (step.else) walk(step.else);
        return;
      case "may":
      case "payToDo":
      case "repeat":
        walk(step.step);
        return;
      case "chooseMode":
        [...modes]
          .sort((a, b) => a - b)
          .forEach((mode) => {
            const chosen = step.modes[mode];
            if (chosen) walk(chosen);
          });
        return;
      default:
        // `doThis`, `doModes`, `createDelayed` choose nothing now; actions are only visited.
        visit(step);
    }
  };
  if (program) walk(program);
}

/** The `payload.type` of a Reflexive Trigger's item (389.1, `reflexive.ts`). */
export const REFLEXIVE_ITEM = "reflexive";

/**
 * The payload of a Reflexive Trigger's item: the steps it executes, written
 * in the effect that created it (it has no ability of its own), and its
 * "you may" (388.4), `decided` once answered "yes".
 */
export interface ReflexivePayload {
  readonly type: typeof REFLEXIVE_ITEM;
  /** The definition of the source when it was created, or null without a source. */
  readonly defId: string | null;
  readonly step: Step;
  readonly may?: true;
  readonly decided?: true;
}

/** The effect an item executes: a card's `effect`, its ability's, or a Reflexive Trigger's. */
export function effectOfItem(
  state: GameState,
  item: ChainItem,
  defs: CardDefinitionMap,
): Step | undefined {
  if (item.payload.type === REFLEXIVE_ITEM) {
    return (item.payload as unknown as ReflexivePayload).step;
  }
  const defOf = (defId: string) => (Object.hasOwn(defs, defId) ? defs[defId] : undefined);
  if (item.kind === "card") {
    const card = item.sourceId === undefined ? undefined : state.cards[item.sourceId];
    return card ? defOf(card.defId)?.effect : undefined;
  }
  // An ability item's payload names the definition its ability is read from,
  // or carries the ability itself (one derived from a keyword).
  const { defId, ability: carried } = item.payload as { defId?: unknown; ability?: Ability };
  if (typeof defId !== "string") return undefined;
  const ability =
    carried ?? defOf(defId)?.abilities?.find((candidate) => candidate.id === item.abilityId);
  return ability?.kind === "activated" || ability?.kind === "triggered"
    ? ability.effect
    : undefined;
}

/** 811.1.d: the battlefield a spell played from face down was hidden at. */
function hiddenAtOf(item: ChainItem): { readonly hiddenAt?: CardInstanceId } {
  const { hiddenAt } = item.payload;
  return item.kind === "card" && typeof hiddenAt === "string"
    ? { hiddenAt: hiddenAt as CardInstanceId }
    : {};
}

/** The frame an item's effect runs with: its own, or the controller with nothing chosen. */
export function frameOfItem(item: ChainItem): ExecutorFrame {
  const frame = item.frame ?? {
    source: item.sourceId ?? null,
    sourceType: item.kind === "card" ? "spell" : "ability",
    controller: item.controller,
    bindings: {},
    targets: {},
    modes: [],
  };
  const hidden = hiddenAtOf(item);
  // Sem restrição, o próprio frame do item (quem o lê pode mutá-lo).
  return hidden.hiddenAt === undefined ? frame : { ...frame, ...hidden };
}

/* ---------------------------------------------------------------- */
/*  [Repeat] (820.2)                                                */
/* ---------------------------------------------------------------- */

/*
 * The choices of each additional execution are made as the spell is played and
 * kept in the item's frame: targets under `bind#<execution>` in `targets` (so
 * what counts an item's targets, Deflect and "chooses me" included, counts
 * every choice), modes in `repeatModes`.
 */

/** The key in `frame.targets` of `bind` chosen for `execution` (1 is the first). */
export function executionBind(bind: string, execution: number): string {
  return execution === 1 ? bind : `${bind}#${execution}`;
}

/** The executions `item` chose for: 1, and one for each [Repeat] with choices. */
export function executionsOf(item: ChainItem): number[] {
  const found = new Set([1]);
  for (const key of Object.keys(item.frame?.targets ?? {})) {
    const [, execution] = key.split("#");
    if (execution !== undefined) found.add(Number(execution));
  }
  (item.frame?.repeatModes ?? []).forEach((modes, index) => {
    if (modes.length > 0) found.add(index + 2);
  });
  return [...found].sort((a, b) => a - b);
}

/** The entries of `record` chosen for `execution`, by their plain name. */
function ofExecution<T>(record: Readonly<Record<string, T>>, execution: number): Record<string, T> {
  const own: Record<string, T> = {};
  for (const [key, value] of Object.entries(record)) {
    const [bind, suffix] = key.split("#");
    if (Number(suffix ?? 1) === execution) own[bind!] = value;
  }
  return own;
}

/** `item` as one execution sees it: its own targets and destinations (by plain name) and modes. */
export function executionView(item: ChainItem, execution: number): ChainItem {
  const frame = frameOfItem(item);
  const targets = ofExecution(frame.targets, execution);
  const modes = execution === 1 ? frame.modes : (frame.repeatModes?.[execution - 2] ?? []);
  return {
    ...item,
    frame: {
      ...frame,
      targets,
      modes,
      ...(frame.destinations === undefined
        ? {}
        : { destinations: ofExecution(frame.destinations, execution) }),
    },
  };
}

/* ---------------------------------------------------------------- */
/*  Legality (355.9, 359.3.e.2)                                     */
/* ---------------------------------------------------------------- */

export function evalCtxOf(
  frame: ExecutorFrame,
  defs: CardDefinitionMap,
  rules: EvalContext["rules"],
  targets: Readonly<Record<string, readonly CardInstanceId[]>> = frame.targets,
) {
  return {
    defs,
    rules,
    source: frame.source,
    ...(frame.sourceType === undefined ? {} : { sourceType: frame.sourceType }),
    controller: frame.actor ?? frame.controller,
    // Earlier targets can restrict later ones (`in: { bound }`).
    bindings: { ...targets, ...frame.bindings },
    ...(frame.paidAdditional === undefined ? {} : { paidAdditional: frame.paidAdditional }),
    ...(frame.sourceLocation === undefined ? {} : { sourceLocation: frame.sourceLocation }),
    ...(frame.eventPlayer === undefined ? {} : { eventPlayer: frame.eventPlayer }),
    ...(frame.sourceLocation === undefined ? {} : { sourceLocation: frame.sourceLocation }),
    ...(frame.eventBattlefield === undefined ? {} : { eventBattlefield: frame.eventBattlefield }),
    ...(frame.eventFrom === undefined ? {} : { eventFrom: frame.eventFrom }),
    ...(frame.eventTo === undefined ? {} : { eventTo: frame.eventTo }),
    ...(frame.snapshots === undefined ? {} : { snapshots: frame.snapshots }),
    ...(frame.hiddenAt === undefined ? {} : { hiddenAt: frame.hiddenAt }),
  } satisfies EvalContext;
}

/** Whether a target spec's condition holds now (a spec without one always does). */
function specApplies(state: GameState, spec: TargetSpec, ctx: EvalContext): boolean {
  return spec.condition === undefined || evaluateCondition(state, spec.condition, ctx);
}

/**
 * 355.9: the legal targets of `spec` now: matching its filter (355.9.a–b),
 * not untargetable for the controller (758) and not the spell itself (355.9.c).
 */
export function legalTargets(
  state: GameState,
  spec: TargetSpec,
  ctx: EvalContext,
  self?: CardInstanceId,
): CardInstanceId[] {
  const found = objectsMatching(state, spec.filter, ctx, { targeting: true });
  return withinHiddenBattlefield(state, found, spec.filter, ctx).filter((id) => id !== self);
}

/**
 * The objects a play could choose as targets now (355.6–355.14): the legal
 * options of its effect's target choices, before the choices are made. Used to
 * price a play with "spells that choose me / a matching target" modifiers
 * (356.4: Sandswept Tomb, Irelia - Graceful) without assuming a target the
 * play could not choose. A choice that reads a binding nobody made yet is
 * skipped.
 */
export function possibleTargetsOf(
  state: GameState,
  item: ChainItem,
  defs: CardDefinitionMap,
  rules: Pick<EngineRules, "effectProviders">,
  modes: readonly number[] = [],
): CardInstanceId[] {
  const program = effectOfItem(state, item, defs);
  if (program === undefined) return [];
  const frame = frameOfItem(item);
  const initial = (frame.targets ?? {}) as Record<string, CardInstanceId[]>;
  const knownOf = (targets: Readonly<Record<string, readonly CardInstanceId[]>>) =>
    evalCtxOf(frame, defs, rules, targets);
  const specs = targetSpecsOf(program, modes, undefined, (step) =>
    ifAtPlay(state, step, knownOf(initial)),
  );
  if (specs.length === 0) return [];
  const self = item.kind === "card" ? item.sourceId : undefined;
  const found = new Set<CardInstanceId>();
  let budget = 512;
  const walk = (index: number, known: Record<string, CardInstanceId[]>): void => {
    if (index >= specs.length || budget <= 0) return;
    budget -= 1;
    const spec = specs[index]!;
    if (readsOtherThan(spec, Object.keys(known))) return;
    const ctx = knownOf(known);
    if (spec.condition !== undefined && !specApplies(state, spec, ctx)) {
      walk(index + 1, known);
      return;
    }
    const options = legalTargets(state, spec, ctx, self);
    if (tooFew(spec, options, state, ctx)) return;
    const request = targetRequest(
      spec,
      options,
      splitBonusOf(state, spec, item.controller, defs, rules),
      state,
      ctx,
      program,
    );
    if (request.max === 0) {
      walk(index + 1, known);
      return;
    }
    const choices: CardInstanceId[][] = [];
    if (request.min === 0) choices.push([]);
    for (const id of options) choices.push([id]);
    if (request.max > 1) choices.push(options.slice(0, request.max));
    for (const chosen of choices) {
      for (const id of chosen) found.add(id);
      walk(index + 1, { ...known, [spec.bind]: chosen });
    }
  };
  walk(0, initial);
  return [...found];
}

/**
 * 359.3.e.2: whether `id`, chosen for `spec`, is still a legal target. A card
 * that changed zones is a new object (124): its old id is gone (359.3.e.4).
 */
export function isLegalTarget(
  state: GameState,
  spec: TargetSpec,
  id: CardInstanceId,
  ctx: EvalContext,
): boolean {
  return (
    matchesFilter(state, id, spec.filter, ctx) &&
    !isUntargetable(state, id, ctx) &&
    withinHiddenBattlefield(state, [id], spec.filter, ctx).length === 1
  );
}

/**
 * 715.3: the Bonus Damage that raises the amount `spec` splits, for the targets' cap
 * (355.14.c): that of `controller`'s effects now; 0 for a spec that is not a split.
 */
export function splitBonusOf(
  state: GameState,
  spec: TargetSpec,
  controller: Seat,
  defs: CardDefinitionMap,
  rules: Pick<EngineRules, "effectProviders">,
): number {
  return spec.kind === "split" ? bonusDamageOf(state, defs, controller, rules.effectProviders) : 0;
}

/**
 * The `chooseObjects` request for `spec` among `options`: its bounds (355.13, 355.14.c).
 * `bonus` is the Bonus Damage of a split (`splitBonusOf`, 715.3): it raises the amount, so
 * the most targets a split may have ("among any number of units", at most one damage each)
 * rises with it. An explicit "up to N" stays N.
 */
function splitTotalOf(
  spec: SplitStep,
  state: GameState | undefined,
  evalCtx: EvalContext | undefined,
): number {
  if (typeof spec.total === "number") return spec.total;
  if (state === undefined || evalCtx === undefined) {
    throw new InternalEngineError("A dynamic split total needs the state to read it");
  }
  const value = evaluateAmount(state, spec.total, evalCtx);
  if (!Number.isInteger(value) || value < 0) {
    throw new InternalEngineError(`A split total needs a whole non-negative number, not ${value}`);
  }
  return value;
}

/**
 * #639: the kind of the first step of `program` that acts on the objects bound
 * to `bind` (its `target` is `{ bound: bind }`): "ready" for "ready 2 runes",
 * "deal" for "deal 2 to a unit". Undefined when no step reads it as its target.
 */
export function actionOfBound(program: Step | undefined, bind: string): string | undefined {
  const walk = (node: unknown): string | undefined => {
    if (Array.isArray(node)) {
      for (const child of node) {
        const found = walk(child);
        if (found !== undefined) return found;
      }
      return undefined;
    }
    if (node === null || typeof node !== "object") return undefined;
    const record = node as Readonly<Record<string, unknown>>;
    const target = record.target as { readonly bound?: unknown } | undefined;
    if (
      typeof record.kind === "string" &&
      typeof target === "object" &&
      target !== null &&
      target.bound === bind
    ) {
      return record.kind;
    }
    for (const value of Object.values(record)) {
      const found = walk(value);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  return walk(program);
}

export function targetRequest(
  spec: TargetSpec,
  options: readonly CardInstanceId[],
  bonus = 0,
  state?: GameState,
  evalCtx?: EvalContext,
  program?: Step,
): DecisionRequest & { readonly kind: "chooseObjects" } {
  let min: number;
  let max: number;
  if (spec.kind === "split") {
    const total = splitTotalOf(spec, state, evalCtx) + bonus;
    max = Math.min(spec.upTo ?? total, total);
    min = spec.upTo === undefined ? Math.min(1, max) : 0;
  } else if (spec.count === "anyNumber") {
    min = 0;
    max = options.length;
  } else if ("upTo" in spec.count) {
    min = 0;
    max = spec.count.upTo;
  } else {
    min = spec.count.exact;
    max = spec.count.exact;
  }
  const action = actionOfBound(program, spec.bind);
  const base = {
    kind: "chooseObjects" as const,
    options: [...options],
    min,
    max: Math.min(max, options.length),
    target: true as const,
    ...(action === undefined ? {} : { action }),
  };
  if (spec.kind !== "choose" || spec.maxTotalMight === undefined) return base;
  if (state === undefined || evalCtx === undefined) {
    throw new InternalEngineError("maxTotalMight needs the state to read the units' Might");
  }
  const maxMight = evaluateAmount(state, spec.maxTotalMight, evalCtx);
  if (!Number.isFinite(maxMight) || !Number.isInteger(maxMight) || maxMight < 0) {
    throw new InternalEngineError(
      `maxTotalMight needs a whole non-negative number, not ${maxMight}`,
    );
  }
  return {
    ...base,
    totalMight: {
      max: maxMight,
      mights: options.map((id) => mightOfObject(state, evalCtx, id)),
    },
  };
}

/** Whether `spec` cannot be satisfied with `options` (355.8, 403.3, 403.4). */
function tooFew(
  spec: TargetSpec,
  options: readonly CardInstanceId[],
  state?: GameState,
  evalCtx?: EvalContext,
): boolean {
  if (spec.kind === "split") {
    return (
      spec.upTo === undefined && options.length < Math.min(1, splitTotalOf(spec, state, evalCtx))
    );
  }
  return (
    typeof spec.count === "object" && "exact" in spec.count && options.length < spec.count.exact
  );
}

export function targetedEvent(
  item: ChainItem,
  targets: readonly CardInstanceId[],
  state?: GameState,
): GameEvent {
  const snapshot =
    state === undefined
      ? undefined
      : targets.flatMap((target) => {
          const instance = state.cards[target];
          if (instance === undefined) return [];
          const where = locateCard(state, target);
          const hidden =
            where !== null &&
            (where.zone === "hand" ||
              where.zone === "mainDeck" ||
              where.zone === "runeDeck" ||
              where.zone === "facedown");
          return [
            {
              target,
              ...(hidden ? {} : { defId: instance.defId }),
              owner: instance.owner,
              controller: instance.controller,
            },
          ];
        });
  const sourceDefId =
    state === undefined || item.sourceId === null || item.sourceId === undefined
      ? undefined
      : state.cards[item.sourceId]?.defId;
  return {
    kind: "targeted",
    seat: item.frame?.actor ?? item.controller,
    item: item.id,
    source: item.sourceId ?? null,
    sourceType: item.kind === "card" ? "spell" : "ability",
    targets: [...targets],
    ...(snapshot === undefined ? {} : { snapshot }),
    ...(sourceDefId === undefined ? {} : { sourceDefId }),
  };
}

/** Write `targets` for `bind` into the item's frame, creating the frame if needed. */
function recordTargets(item: Draft<ChainItem>, bind: string, targets: readonly CardInstanceId[]) {
  item.frame ??= frameOfItem(item as ChainItem) as Draft<ExecutorFrame>;
  (item.frame.targets as Record<string, CardInstanceId[]>)[bind] = [...targets];
}

/* ---------------------------------------------------------------- */
/*  Step 2 of playing (355.5–355.17, 402)                           */
/* ---------------------------------------------------------------- */

/**
 * The target choices of a card or ability played (355.6–355.14, 402–403.3).
 * A triggered ability chooses when it is finalized instead
 * (`finalizeTriggerTargets`).
 */
export const chooseTargets: ChooseHook = (draft, item, env: FinalizationEnv) => {
  if (item.origin === "triggered") return;
  chooseExecutionTargets(draft, item, env, 1);
};

/** The target choices of one execution of `item` (820.2: each makes its own). */
export function chooseExecutionTargets(
  draft: Parameters<ChooseHook>[0],
  item: Draft<ChainItem>,
  env: FinalizationEnv,
  execution: number,
): void {
  const state = draft as GameState;
  const program = effectOfItem(state, item as ChainItem, env.defs);
  const view = executionView(item as ChainItem, execution);
  const frame = view.frame!;
  const conditionCtx = env.rules ? evalCtxOf(frame, env.defs, env.rules) : undefined;
  const rawSpecs = targetSpecsOf(
    program,
    frame.modes,
    undefined,
    conditionCtx === undefined ? undefined : (step) => ifAtPlay(state, step, conditionCtx),
  );
  if (rawSpecs.length === 0) {
    chooseDestinations(state, item, env, execution);
    return;
  }
  if (!env.rules || !env.choose) {
    throw new InternalEngineError("chooseTargets needs the rules and a chooser");
  }
  const specs = rawSpecs.filter((spec) => specApplies(state, spec, conditionCtx!));
  const self = item.kind === "card" ? item.sourceId : undefined;
  const optionsOf = (spec: TargetSpec, known: Readonly<Record<string, CardInstanceId[]>>) =>
    legalTargets(state, spec, evalCtxOf(frame, env.defs, env.rules!, known), self);
  const noTarget = (spec: TargetSpec, options: readonly CardInstanceId[]): never =>
    env.reject(
      "no_legal_targets",
      `No legal choice for "${spec.bind}" (${options.length} legal option(s)) (355.8, 403.3)`,
    );
  /**
   * Whether the choices from `from` on can still be made with `known` (355.8).
   * One that reads a choice not made yet cannot be checked now: it is checked
   * when the play is redone with that answer.
   */
  const restPossible = (from: number, known: Record<string, CardInstanceId[]>): boolean =>
    specs
      .slice(from)
      .every(
        (spec) =>
          readsOtherThan(spec, Object.keys(known)) ||
          !tooFew(
            spec,
            optionsOf(spec, known),
            state,
            evalCtxOf(frame, env.defs, env.rules!, known),
          ),
      );

  /** What the executions before this one chose, for the player to read. */
  const earlier =
    execution === 1
      ? []
      : Object.entries(frameOfItem(item as ChainItem).targets).flatMap(([key, ids]) =>
          Number(key.split("#")[1] ?? 1) < execution ? [...ids] : [],
        );

  // The targets chosen so far. Once a choice is awaited, the later ones are
  // only checked: each is made when the play is redone with the answers.
  const known: Record<string, CardInstanceId[]> = { ...frame.targets } as Record<
    string,
    CardInstanceId[]
  >;
  let awaiting = false;
  for (const [index, spec] of specs.entries()) {
    // One that reads a choice not made yet is checked once that is answered.
    if (readsOtherThan(spec, Object.keys(known))) continue;
    const all = optionsOf(spec, known);
    const knownCtx = evalCtxOf(frame, env.defs, env.rules!, known);
    if (tooFew(spec, all, state, knownCtx)) noTarget(spec, all);
    if (awaiting) continue;
    // 355.16: no option that makes a later choice impossible.
    const options = all.filter((id) => restPossible(index + 1, { ...known, [spec.bind]: [id] }));
    if (tooFew(spec, options, state, knownCtx)) noTarget(spec, options);
    if (options.length === 0 && !restPossible(index + 1, { ...known, [spec.bind]: [] })) {
      noTarget(spec, options);
    }
    const request = targetRequest(
      spec,
      options,
      splitBonusOf(state, spec, item.controller, env.defs, env.rules),
      state,
      evalCtxOf(frame, env.defs, env.rules, known),
      program,
    );
    const answer = env.choose(
      targetChoiceKey(executionBind(spec.bind, execution)),
      frame.actor ?? item.controller,
      execution === 1 ? request : { ...request, execution, earlier },
    );
    if (answer === undefined) {
      awaiting = true;
      continue;
    }
    const targets = answer as CardInstanceId[];
    known[spec.bind] = targets;
    recordTargets(item, executionBind(spec.bind, execution), targets);
    if (targets.length > 0) {
      env.events?.push(targetedEvent(item as ChainItem, targets, state));
    }
  }
  // 355.4: the Move Destinations come after the units that Move are known.
  if (!awaiting) chooseDestinations(state, item, env, execution);
}

/** 355.4: the destination of each Move of one execution of `item`, before it is paid. */
function chooseDestinations(
  state: GameState,
  item: Draft<ChainItem>,
  env: FinalizationEnv,
  execution: number,
): void {
  if (env.rules === undefined) return;
  for (const move of pendingDestinations(
    state,
    item as ChainItem,
    env.defs,
    env.rules,
    execution,
  )) {
    const answer =
      move.options.length === 0
        ? NO_DESTINATION
        : env.choose!(destinationChoiceKey(move.key), move.seat, move.request);
    // Awaited: the play is redone with the answer.
    if (answer === undefined) return;
    recordDestination(item, move.key, answer as string);
  }
}

/**
 * 355.8, 355.3: whether mode `mode` of the effect can still be played, i.e.
 * every target it chooses has enough legal options. A choice that reads an
 * earlier one (an Equipment "with the same controller" as the chosen unit) is
 * checked for each option of the earlier one: viable if some combination works.
 * `rules` absent (nothing to read the board with): every mode counts as viable.
 */
export function modeViable(
  state: GameState,
  item: ChainItem,
  program: Step | undefined,
  mode: number,
  defs: CardDefinitionMap,
  rules: EngineRules | undefined,
): boolean {
  if (rules === undefined) return true;
  const frame = frameOfItem(item);
  const ctxOf = (known: Readonly<Record<string, readonly CardInstanceId[]>>) =>
    evalCtxOf(frame, defs, rules, known);
  const specs = targetSpecsOf(
    program,
    [mode],
    (spec) => specApplies(state, spec, ctxOf(frame.targets)),
    (step) => ifAtPlay(state, step, ctxOf(frame.targets)),
  );
  const self = item.kind === "card" ? item.sourceId : undefined;
  const possible = (from: number, known: Record<string, CardInstanceId[]>): boolean => {
    const spec = specs[from];
    if (spec === undefined) return true;
    // One that reads a choice nobody makes (a binding made later) is checked when it is played.
    if (readsOtherThan(spec, [...Object.keys(known), ...Object.keys(frame.bindings)])) {
      return possible(from + 1, known);
    }
    const ctx = ctxOf(known);
    const options = legalTargets(state, spec, ctx, self);
    if (tooFew(spec, options, state, ctx)) return false;
    const exact =
      spec.kind === "choose" && typeof spec.count === "object" && "exact" in spec.count
        ? spec.count.exact
        : 0;
    if (exact === 0 || exact >= options.length) {
      return possible(from + 1, { ...known, [spec.bind]: exact === 0 ? [] : options });
    }
    // Each option stands for the choice: a later spec may depend on which one.
    if (exact === 1) {
      return options.some((id) => possible(from + 1, { ...known, [spec.bind]: [id] }));
    }
    return possible(from + 1, { ...known, [spec.bind]: options.slice(0, exact) });
  };
  return possible(0, { ...frame.targets } as Record<string, CardInstanceId[]>);
}

/** The names a spec's filter reads (`{ bound }`). */
function boundNames(value: unknown, out: Set<string> = new Set()): Set<string> {
  if (Array.isArray(value)) value.forEach((item) => boundNames(item, out));
  else if (typeof value === "object" && value !== null) {
    for (const [key, child] of Object.entries(value)) {
      if (key === "bound" && typeof child === "string") out.add(child);
      else boundNames(child, out);
    }
  }
  return out;
}

/** Whether `spec` reads a bound name that is not in `known` (filter, total, condition). */
function readsOtherThan(spec: TargetSpec, known: readonly string[]): boolean {
  return [...boundNames(spec)].some((name) => !known.includes(name));
}

/* ---------------------------------------------------------------- */
/*  Triggered abilities (403.2–403.4)                               */
/* ---------------------------------------------------------------- */

/** The continuation of a triggered ability's target decision. */
export const TRIGGER_TARGETS_CONTINUATION = "triggerTargets";

interface TriggerTargetsFrame {
  readonly item: ChainItemId;
  readonly bind: string;
}

/** What finalizing an item's choices came to (`ChainItemHandler.finalize`). */
export type FinalizeOutcome = void | "waiting" | "removed";

/**
 * 403.2–403.4: choose the targets of a triggered ability being finalized.
 * Each spec not chosen yet is asked in order; "waiting" when a decision is
 * pending (the item stays Pending, and the next finalize goes on). With too
 * few legal options the item leaves the chain, never Finalized: that is not a
 * counter (403.4.a), so nothing reacts to it as one.
 */
export function finalizeTriggerTargets(
  draft: Draft<GameState>,
  item: Draft<ChainItem>,
  ctx: ChainContext,
): FinalizeOutcome {
  const state = draft as GameState;
  const program = effectOfItem(state, item as ChainItem, ctx.defs);
  const itemFrame = frameOfItem(item as ChainItem);
  const conditionCtx = evalCtxOf(itemFrame, ctx.defs, ctx.rules);
  // Read again after each choice: a later one may sit in an `if` that reads it.
  const specs = () =>
    targetSpecsOf(
      program,
      item.frame?.modes ?? [],
      (candidate) => specApplies(state, candidate, conditionCtx),
      (step) =>
        ifAtPlay(state, step, evalCtxOf(frameOfItem(item as ChainItem), ctx.defs, ctx.rules)),
    );
  const done = (spec: TargetSpec) =>
    spec.kind === "chooseEachLocation"
      ? locationsAskedOf(item as ChainItem, spec.bind) >= boardLocations(state).length
      : item.frame !== undefined && Object.hasOwn(item.frame.targets, spec.bind);
  for (;;) {
    const spec = specs().find((candidate) => !done(candidate));
    if (spec === undefined) break;
    const frame = frameOfItem(item as ChainItem);
    const optionsCtx = evalCtxOf(frame, ctx.defs, ctx.rules);
    let allOptions = legalTargets(state, spec, optionsCtx);
    // "At each location": one choice per Location, in order.
    let location: number | undefined;
    if (spec.kind === "chooseEachLocation") {
      location = locationsAskedOf(item as ChainItem, spec.bind);
      const here = boardLocations(state)[location]!;
      allOptions = allOptions.filter((id) => {
        const where = locationOf(state, id);
        return where !== null && sameBoardLocation(where, here);
      });
    }
    // #787: a Weaponmaster choice only offers Equipment whose Equip cost can be paid;
    // with nothing payable the choice is skipped instead of offered.
    const payable = ctx.rules.weaponmasterEquipPayable;
    const usable =
      spec.kind === "choose" && spec.payableEquip === true && payable !== undefined
        ? allOptions.filter((id) =>
            payable(
              state,
              id,
              {
                frame,
                evalCtx: optionsCtx,
                ctx: { defs: ctx.defs, rules: ctx.rules, events: ctx.events },
              },
              item as ChainItem,
            ),
          )
        : allOptions;
    // 809.1.d: a unit whose Deflect cannot be paid is not a choice.
    const values = usable.map((id) => deflectOf(state, item as ChainItem, ctx, [id]));
    const budget = deflectBudget(
      state,
      item as ChainItem,
      ctx,
      values.reduce((sum, value) => sum + value, 0),
    );
    const options = usable.filter((_, index) => values[index]! <= budget);
    if (location !== undefined) markLocationAsked(item, spec.bind, location);
    if (tooFew(spec, options, state, optionsCtx)) {
      removePending(draft, item.id, ctx);
      return "removed";
    }
    if (location !== undefined && options.length === 0) {
      appendTargets(item, spec.bind, []);
      continue;
    }
    const base = targetRequest(
      spec,
      options,
      splitBonusOf(state, spec, item.controller, ctx.defs, ctx.rules),
      state,
      optionsCtx,
      program,
    );
    const costs = values.filter((value) => value <= budget);
    // With several targets, their Deflect together must be payable.
    const request =
      base.max > 1 && costs.some((value) => value > 0)
        ? { ...base, deflect: { max: budget, values: costs } }
        : base;
    if (request.min > 0 && request.deflect !== undefined) {
      const cheapest = [...costs].sort((a, b) => a - b).slice(0, request.min);
      if (cheapest.reduce((sum, value) => sum + value, 0) > budget) {
        removePending(draft, item.id, ctx);
        return "removed";
      }
    }
    if (request.max === 0) {
      // "Up to" with nothing to choose: no target, and no decision (355.13).
      appendTargets(item, spec.bind, []);
      continue;
    }
    const continuation: TriggerTargetsFrame = { item: item.id, bind: spec.bind };
    const asked = askDecision(
      draft,
      itemFrame.actor ?? item.controller,
      request,
      TRIGGER_TARGETS_CONTINUATION,
      continuation as unknown as DecisionValue,
      ctx,
    );
    if (asked !== null) return "waiting";
    // Answered at once (one legal answer): the continuation recorded it.
  }
  // 355.4, 355.5.b: a trigger chooses its Move Destinations as it is finalized, too.
  for (const move of pendingDestinations(state, item as ChainItem, ctx.defs, ctx.rules, 1)) {
    if (move.options.length <= 1) {
      recordDestination(item, move.key, move.options[0] ?? NO_DESTINATION);
      continue;
    }
    const asked = askDecision(
      draft,
      move.seat,
      move.request,
      TRIGGER_DESTINATION_CONTINUATION,
      { item: item.id, key: move.key } as unknown as DecisionValue,
      ctx,
    );
    if (asked !== null) return "waiting";
  }
  // 404.2, 405: the Deflect of everything chosen is paid before it is finalized.
  const owed = deflectOf(state, item as ChainItem, ctx);
  if (owed > 0 && item.payload.deflectPaid !== true) {
    const { seat, use, domains, cost, canPay } = deflectPayer(state, item as ChainItem, ctx);
    askDecision(
      draft,
      seat,
      {
        kind: "yesNo",
        yesViable: canPay(owed),
        chainItem: item.id,
        keyword: "deflect",
        pays: { cost: cost(owed), domains, use },
      },
      TRIGGER_DEFLECT_CONTINUATION,
      { item: item.id },
      ctx,
    );
    return "waiting";
  }
  // 383.4.b: chosen units are `targeted` once the ability is finalized (not if it was removed).
  for (const spec of specs()) {
    const targets = item.frame?.targets[spec.bind] ?? [];
    if (targets.length > 0) {
      ctx.events.push(targetedEvent(item as ChainItem, targets, state));
    }
  }
}

/** The Locations of "at each location", in the order they are asked. */
function boardLocations(state: GameState): Location[] {
  return [
    { kind: "base", seat: "p1" },
    { kind: "base", seat: "p2" },
    ...state.battlefields.map((bf): Location => ({ kind: "battlefield", id: bf.card })),
  ];
}

/** How many Locations of `bind` were already asked (kept in the item's payload). */
function locationsAskedOf(item: ChainItem, bind: string): number {
  const asked = item.payload.locationsAsked as Readonly<Record<string, number>> | undefined;
  return asked?.[bind] ?? 0;
}

function markLocationAsked(item: Draft<ChainItem>, bind: string, location: number): void {
  const asked = item.payload.locationsAsked as Record<string, number> | undefined;
  item.payload = { ...item.payload, locationsAsked: { ...asked, [bind]: location + 1 } };
}

/** `recordTargets`, adding to what an earlier Location chose. */
function appendTargets(
  item: Draft<ChainItem>,
  bind: string,
  targets: readonly CardInstanceId[],
): void {
  recordTargets(item, bind, [...(item.frame?.targets[bind] ?? []), ...targets]);
}

/* ---------------------------------------------------------------- */
/*  Deflect of a triggered ability (809.1.c–d, 404.2, 405)          */
/* ---------------------------------------------------------------- */

/** The continuation of the "pay Deflect?" decision of a triggered ability. */
export const TRIGGER_DEFLECT_CONTINUATION = "triggerDeflect";

/** What an item's controller pays, pays with and may still afford for [Deflect]. */
function deflectPayer(state: GameState, item: ChainItem, ctx: ChainContext) {
  const seat = item.frame?.actor ?? item.controller;
  const defId = item.payload.defId;
  const def = typeof defId === "string" && Object.hasOwn(ctx.defs, defId) ? ctx.defs[defId] : null;
  const use = { kind: "triggeredAbility" as const, sourceType: def?.type ?? ("spell" as const) };
  const domains = def?.domains ?? [];
  const cost = (power: number) => ({ energy: 0, power: Array<PowerSymbol>(power).fill("A") });
  const canPay = (power: number) =>
    power === 0 ||
    canonicalPayment(state, seat, cost(power), ctx.defs, domains, spendContext(state, use)) !==
      null;
  return { seat, use, domains, cost, canPay };
}

/** The Power [Deflect] adds to `item` for choosing `targets` (all of its targets by default). */
function deflectOf(
  state: GameState,
  item: ChainItem,
  ctx: ChainContext,
  targets?: readonly CardInstanceId[],
): number {
  const chosen =
    targets === undefined
      ? item
      : { ...item, frame: { ...frameOfItem(item), targets: { probe: targets } } };
  return deflectPowerOf(state, chosen, ctx.defs, ctx.rules.effectProviders);
}

/**
 * 809.1.d: the Power the controller can still add for [Deflect] after what the
 * item already chose, counted up to `limit`.
 */
function deflectBudget(state: GameState, item: ChainItem, ctx: ChainContext, limit: number) {
  const committed = deflectOf(state, item, ctx);
  const { canPay } = deflectPayer(state, item, ctx);
  let left = 0;
  while (left < limit && canPay(committed + left + 1)) left += 1;
  return left;
}

/** Records the answer to the "pay Deflect?" decision: no removes the ability (405.2). */
export const resumeTriggerDeflect: DecisionContinuation = (
  draft,
  answer,
  saved,
  ctx: ResumeContext,
) => {
  const { item: id } = saved as unknown as { item: ChainItemId };
  const item = draft.chain.items.find((candidate) => candidate.id === id);
  if (!item || item.status !== "pending") {
    throw new InternalEngineError(`No Pending item ${String(id)} to pay Deflect for`);
  }
  if (answer !== true) {
    removeFromChain(draft, item.id, ctx);
    return;
  }
  const state = draft as GameState;
  const power = deflectOf(state, item as ChainItem, ctx);
  const { seat, use, domains, cost } = deflectPayer(state, item as ChainItem, ctx);
  const paid = payCost(draft.runePools[seat], cost(power), domains, {
    context: spendContext(state, use),
  });
  if (isIllegalIntentError(paid)) {
    throw new IllegalIntentError(
      "cannot_pay_cost",
      `Not enough Power to pay Deflect: ${paid.message}`,
      null,
    );
  }
  draft.runePools[seat] = paid;
  recordSpent(draft, seat, { energy: 0, power });
  item.payload = { ...item.payload, deflectPaid: true };
};

/** Records the answer to a triggered ability's target decision. */
export const resumeTriggerTargets: DecisionContinuation = (draft, answer, saved) => {
  const { item: id, bind } = saved as unknown as TriggerTargetsFrame;
  const item = draft.chain.items.find((candidate) => candidate.id === id);
  if (!item || item.status !== "pending") {
    throw new InternalEngineError(`No Pending item ${String(id)} to choose targets for`);
  }
  // `targeted` is emitted when the finalization completes, after Deflect is paid.
  appendTargets(item, bind, answer as CardInstanceId[]);
};

/** The continuation of a triggered ability's Move Destination decision (355.4). */
export const TRIGGER_DESTINATION_CONTINUATION = "triggerDestination";

/** Records the answer to a triggered ability's Move Destination decision. */
export const resumeTriggerDestination: DecisionContinuation = (draft, answer, saved) => {
  const { item: id, key } = saved as unknown as { item: ChainItemId; key: string };
  const item = draft.chain.items.find((candidate) => candidate.id === id);
  if (!item || item.status !== "pending") {
    throw new InternalEngineError(`No Pending item ${String(id)} to choose a destination for`);
  }
  recordDestination(item, key, String(answer));
};

/** 403.4: a Pending item leaves the chain without being Finalized (not a counter, 403.4.a). */
function removePending(draft: Draft<GameState>, id: ChainItemId, ctx: ChainContext): void {
  const item = draft.chain.items.find((candidate) => candidate.id === id);
  if (!item) throw new InternalEngineError(`No item ${id} to remove`);
  const seat = item.controller;
  removeFromChain(draft, id, ctx);
  ctx.events.push({ kind: "chainItemRemoved", seat, item: id, reason: "noLegalTargets" });
}

/* ---------------------------------------------------------------- */
/*  Making new choices (750–755)                                    */
/* ---------------------------------------------------------------- */

/**
 * 752.1: the choices `newChoices` remakes for `item`: its targets, in order.
 * Modes, Locations and destinations are not chosen while playing yet, so
 * there is nothing of theirs to remake.
 */
export function remadeSpecs(
  state: GameState,
  item: ChainItem,
  defs: CardDefinitionMap,
  rules: EvalContext["rules"] = { effectProviders: [] },
): TargetSpec[] {
  const frame = frameOfItem(item);
  const conditionCtx = evalCtxOf(frame, defs, rules);
  return targetSpecsOf(
    effectOfItem(state, item, defs),
    item.frame?.modes ?? [],
    (spec) => specApplies(state, spec, conditionCtx),
    (step) => ifAtPlay(state, step, conditionCtx),
  );
}

/**
 * 753.1–753.3: the legal options for `specs[index]`, with the earlier ones
 * remade as `known`. The same legality as when the item was played (355.9,
 * 355.16: no option that makes a later choice impossible), never the item
 * itself. Null when the choice cannot be made: then the instruction is
 * negated (753.2).
 */
export function remakeOptions(
  state: GameState,
  item: ChainItem,
  specs: readonly TargetSpec[],
  index: number,
  known: Readonly<Record<string, CardInstanceId[]>>,
  ctx: Pick<ChainContext, "defs" | "rules">,
): CardInstanceId[] | null {
  const frame = frameOfItem(item);
  const self = item.kind === "card" ? item.sourceId : cardInstanceId(item.id);
  const optionsOf = (spec: TargetSpec, with_: Readonly<Record<string, CardInstanceId[]>>) =>
    legalTargets(state, spec, evalCtxOf(frame, ctx.defs, ctx.rules, with_), self);
  const restPossible = (from: number, with_: Readonly<Record<string, CardInstanceId[]>>) =>
    specs
      .slice(from)
      .every(
        (spec) =>
          readsOtherThan(spec, Object.keys(with_)) ||
          !tooFew(
            spec,
            optionsOf(spec, with_),
            state,
            evalCtxOf(frame, ctx.defs, ctx.rules, with_),
          ),
      );
  const spec = specs[index]!;
  const all = optionsOf(spec, known);
  const knownCtx = evalCtxOf(frame, ctx.defs, ctx.rules, known);
  if (tooFew(spec, all, state, knownCtx)) return null;
  const options = all.filter((id) => restPossible(index + 1, { ...known, [spec.bind]: [id] }));
  if (tooFew(spec, options, state, knownCtx)) return null;
  if (options.length === 0 && !restPossible(index + 1, { ...known, [spec.bind]: [] })) return null;
  return options;
}

/**
 * 753–754: the remade targets replace every earlier choice of the item, and
 * each target chosen is `targeted` again, even one chosen before (754).
 */
export function recordNewTargets(
  item: Draft<ChainItem>,
  choices: readonly { readonly bind: string; readonly spec: TargetSpec }[],
  chosen: Readonly<Record<string, readonly CardInstanceId[]>>,
  events: GameEvent[],
  state?: GameState,
  destinations: Readonly<Record<string, string>> = {},
): void {
  item.frame ??= frameOfItem(item as ChainItem) as Draft<ExecutorFrame>;
  item.frame.targets = {};
  delete item.frame.invalid;
  for (const [key, destination] of Object.entries(destinations)) {
    recordDestination(item, key, destination);
  }
  for (const { bind } of choices) {
    const targets = chosen[bind] ?? [];
    recordTargets(item, bind, targets);
    if (targets.length > 0) events.push(targetedEvent(item as ChainItem, targets, state));
  }
}

/* ---------------------------------------------------------------- */
/*  Resolution (359.3.e)                                            */
/* ---------------------------------------------------------------- */

/**
 * 359.3.e.2–359.3.e.9: the frame `program` begins resolving with. Targets that
 * are no longer legal are dropped (359.3.e.8: the rest are acted on); a
 * target set left empty is `invalid` (359.3.e.7).
 */
export function revalidateTargets(
  state: GameState,
  frame: ExecutorFrame,
  program: Step | undefined,
  ctx: Pick<ChainContext, "defs" | "rules">,
): ExecutorFrame {
  const baseCtx = evalCtxOf(frame, ctx.defs, ctx.rules);
  const specs = targetSpecsOf(program, frame.modes, (spec) =>
    specApplies(state, spec, baseCtx),
  ).filter((spec) => Object.hasOwn(frame.targets, spec.bind));
  if (specs.length === 0) return frame;
  const targets: Record<string, CardInstanceId[]> = { ...frame.targets } as Record<
    string,
    CardInstanceId[]
  >;
  const invalid = new Set(frame.invalid ?? []);
  for (const spec of specs) {
    // In order: a later target that reads an earlier one sees what is left of it.
    const evalCtx = evalCtxOf(frame, ctx.defs, ctx.rules, targets);
    const chosen = frame.targets[spec.bind] ?? [];
    const legal = chosen.filter((id) => isLegalTarget(state, spec, id, evalCtx));
    targets[spec.bind] = legal;
    if (chosen.length > 0 && legal.length === 0) invalid.add(spec.bind);
  }
  return { ...frame, targets, invalid: [...invalid] };
}

const chosenIds = (value: DecisionValue): CardInstanceId[] =>
  Array.isArray(value) ? value.map((id) => cardInstanceId(String(id))) : [];

/** The targets `step` is left with as it resolves (already revalidated). */
function chosenTargets(step: TargetSpec, env: StepEnv): CardInstanceId[] {
  return [...(env.frame.targets[step.bind] ?? [])];
}

/** Bounds of a resolution choice among `available` options (355.13). */
function resolutionBounds(count: TargetCount, available: number): { min: number; max: number } {
  if (count === "anyNumber") return { min: 0, max: available };
  if ("upTo" in count) return { min: 0, max: Math.min(count.upTo, available) };
  const exact = Math.min(count.exact, available);
  return { min: exact, max: exact };
}

interface ResolutionChoiceMemo {
  readonly seats: readonly Seat[];
  readonly at: number;
  readonly chosen: readonly CardInstanceId[];
}

/** The effect of the Chain item resolving now (#639: what a resolution choice is for). */
function resolvingProgram(state: GameState, env: StepEnv): Step | undefined {
  const item = state.chain.items.find((candidate) => candidate.id === state.chain.resolvingItem);
  return item === undefined ? undefined : effectOfItem(state, item, env.ctx.defs);
}

/**
 * Ask each seat in `seats` (from `at` on) to choose objects matching `step`'s
 * filter, with the filter read relative to that seat ("a gear they control").
 * A seat with no option skips the choice; the choices add up in seat order.
 */
function resolutionChoice(
  draft: Draft<GameState>,
  step: ChooseStep,
  env: StepEnv,
  seats: readonly Seat[],
  at: number,
  chosen: readonly CardInstanceId[],
): StepOutcome {
  const state = draft as GameState;
  for (let i = at; i < seats.length; i += 1) {
    const seat = seats[i]!;
    const evalCtx: EvalContext = { ...env.evalCtx, controller: seat };
    const found = objectsMatching(state, step.filter, evalCtx, { targeting: true });
    const options = withinHiddenBattlefield(state, found, step.filter, evalCtx);
    if (options.length === 0) continue;
    const { min, max } = resolutionBounds(step.count, options.length);
    if (max === 0) continue;
    // #616: with exactly as many options as must be chosen there is no choice to make.
    if (min === max && max === options.length) {
      return resolutionChoice(draft, step, env, seats, i + 1, [...chosen, ...options]);
    }
    const action = actionOfBound(resolvingProgram(state, env), step.bind);
    return {
      ask: {
        kind: "chooseObjects",
        options,
        min,
        max,
        ...(action === undefined ? {} : { action }),
      },
      seat,
      memo: { seats, at: i + 1, chosen } as unknown as DecisionValue,
    };
  }
  const unique = [...new Set(chosen)];
  return { did: unique.length > 0, value: unique };
}

/** At resolution, `choose` binds its legal targets; a resolution choice asks now. */
const chooseHandler: StepHandler<ChooseStep> = {
  run: (draft, step, env): StepOutcome => {
    // A choice inside a conditional branch that was not collected as a target
    // (#1176: the branch condition was not known while playing) is made now.
    const pending = !Object.hasOwn(env.frame.targets, step.bind);
    if (step.when !== "resolution" && pending && step.condition !== undefined) {
      // A target skipped when played because its own condition was false does
      // nothing while resolving if the condition still does not hold.
      if (!evaluateCondition(draft as GameState, step.condition, env.evalCtx)) {
        return { did: false, value: [] };
      }
    }
    if (step.when === "resolution" || pending) {
      const seats = chooserSeats(
        draft as GameState,
        env.evalCtx,
        step.chooser,
        step.order,
        env.ctx.events,
      );
      return resolutionChoice(draft, step, env, seats, 0, []);
    }
    const targets = chosenTargets(step, env);
    return { did: targets.length > 0, value: targets };
  },
  resume: (draft, step, answer, env, memo): StepOutcome => {
    const saved = memo as unknown as ResolutionChoiceMemo;
    if (typeof saved !== "object" || saved === null || !Array.isArray(saved.seats)) {
      throw new InternalEngineError("Malformed resolution choice memo");
    }
    const chosen = [...saved.chosen, ...chosenIds(answer)];
    return resolutionChoice(draft, step, env, saved.seats, saved.at, chosen);
  },
};

interface EachLocationMemo {
  readonly locations: readonly Location[];
  readonly at: number;
  readonly chosen: readonly CardInstanceId[];
  readonly seat: Seat;
}

function sameBoardLocation(a: Location, b: Location): boolean {
  return a.kind === "base"
    ? b.kind === "base" && a.seat === b.seat
    : b.kind === "battlefield" && a.id === b.id;
}

/**
 * Ask the chooser once for each Location of \`locations\` from \`at\` on that
 * still has matching candidates. Locations with none are skipped; the choices
 * add up in Location order.
 */
function eachLocationChoice(
  draft: Draft<GameState>,
  step: ChooseEachLocationStep,
  env: StepEnv,
  seat: Seat,
  locations: readonly Location[],
  at: number,
  chosen: readonly CardInstanceId[],
): StepOutcome {
  const state = draft as GameState;
  const evalCtx: EvalContext = { ...env.evalCtx, controller: seat };
  const matching = withinHiddenBattlefield(
    state,
    objectsMatching(state, step.filter, evalCtx, { targeting: true }),
    step.filter,
    evalCtx,
  );
  for (let i = at; i < locations.length; i += 1) {
    const location = locations[i]!;
    const options = matching.filter((id) => {
      const where = locationOf(state, id);
      return where !== null && sameBoardLocation(where, location);
    });
    if (options.length === 0) continue;
    const { min, max } = resolutionBounds(step.count, options.length);
    if (max === 0) continue;
    return {
      ask: { kind: "chooseObjects", options, min, max },
      seat,
      memo: { locations, at: i + 1, chosen, seat } as unknown as DecisionValue,
    };
  }
  return { did: chosen.length > 0, value: [...chosen] };
}

const chooseEachLocationHandler: StepHandler<ChooseEachLocationStep> = {
  run: (draft, step, env): StepOutcome => {
    const state = draft as GameState;
    // Chosen as the ability was finalized: bind what is still legal.
    if (Object.hasOwn(env.frame.targets, step.bind)) {
      const targets = chosenTargets(step, env);
      return { did: targets.length > 0, value: targets };
    }
    const seat =
      step.chooser === undefined
        ? env.frame.controller
        : seatOfPlayer(state, env.evalCtx, step.chooser, env.ctx.events);
    return eachLocationChoice(draft, step, env, seat, boardLocations(state), 0, []);
  },
  resume: (draft, step, answer, env, memo): StepOutcome => {
    const saved = memo as unknown as EachLocationMemo;
    if (typeof saved !== "object" || saved === null || !Array.isArray(saved.locations)) {
      throw new InternalEngineError("Malformed each-location choice memo");
    }
    const chosen = [...saved.chosen, ...chosenIds(answer)];
    return eachLocationChoice(draft, step, env, saved.seat, saved.locations, saved.at, chosen);
  },
};

/** `chooseOption`: binds the chosen option string (a resolution-time choice). */
const chooseOptionHandler: StepHandler<ChooseOptionStep> = {
  run: (draft, step, env): StepOutcome => {
    const seat =
      step.chooser === undefined
        ? env.frame.controller
        : seatOfPlayer(draft as GameState, env.evalCtx, step.chooser, env.ctx.events);
    return { ask: { kind: "chooseOption", options: step.options }, seat };
  },
  resume: (_draft, _step, answer): StepOutcome => {
    if (typeof answer !== "string") {
      throw new InternalEngineError("chooseOption answers an option string");
    }
    return { did: true, value: answer };
  },
};

/**
 * At resolution, `split` asks how its amount is divided among the legal
 * targets: at least 1 each and all of it (355.14.e–355.14.g). The division is
 * kept in `frame.splits[bind]` for the step that deals it.
 */
const splitHandler: StepHandler<SplitStep> = {
  run: (draft, step, env): StepOutcome => {
    const targets = chosenTargets(step, env);
    if (targets.length === 0) return { did: false, value: [] };
    // 715.3: Bonus Damage raises the damage that is split, and with it the most targets
    // that could be chosen (355.14.c, `splitBonusOf`).
    const total =
      splitTotalOf(step, draft as GameState, env.evalCtx) +
      bonusDamageOf(
        draft as GameState,
        env.ctx.defs,
        env.frame.controller,
        env.ctx.rules.effectProviders,
      );
    if (total <= 0) return { did: false, value: [] };
    // The Bonus Damage can be gone by now (its source left): each target needs at least 1
    // (355.14.g), so the last ones chosen, which the damage no longer reaches, get none.
    const reached = targets.slice(0, total);
    if (reached.length === 0) return { did: false, value: [] };
    return { ask: { kind: "distribute", total, targets: reached, minEach: 1 } };
  },
  resume: (_draft, step, answer, env): StepOutcome => {
    const division = answer as Record<string, number>;
    // Only the targets the damage reached (see `run`).
    return {
      did: true,
      value: chosenTargets(step, env).filter((id) => Object.hasOwn(division, id)),
      split: division,
    };
  },
};

/** The built-in handlers of the target steps. */
export const TARGET_STEP_HANDLERS: Readonly<Record<string, StepHandler>> = Object.freeze({
  choose: chooseHandler as StepHandler,
  chooseOption: chooseOptionHandler as StepHandler,
  chooseEachLocation: chooseEachLocationHandler as StepHandler,
  split: splitHandler as StepHandler,
});
