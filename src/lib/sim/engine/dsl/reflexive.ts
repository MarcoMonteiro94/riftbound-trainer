/**
 * Reflexive Triggers (387–389): "Do this: …", "Do this N times: …", "Do the
 * following based on …" (`doThisWhen`) and "Do one of the following: …"
 * inside an effect.
 *
 * - **Creating** (389.1–389.2): the `doThis` step puts its `step` on the
 *   chain as a new Pending item, `times` of them in order, and goes no further
 *   than that first step of playing it (389.2). `doModes` (388.1.b) first asks
 *   the controller which modes (`chooseMode`, distinct unless the script says
 *   `repeat`), then creates one item per chosen mode, in the order they are
 *   written. `doThisWhen` creates one item for every branch whose condition
 *   holds; two or more queue in `pendingTriggers` so their controller orders
 *   them (`orderItems`, 389.2). Each item is an ability item of type `REFLEXIVE_ITEM` with
 *   `origin: "triggered"` (a Reflexive Trigger is a Triggered Ability, 388;
 *   346.1), controlled by the effect's controller, and carries its own steps
 *   (it has no printed ability to read them from). Its frame starts with what
 *   the effect had bound ("it"), so the reflexive part can read it.
 * - **Finalizing** (`settleChain`, once the effect that created it is done):
 *   its "you may" (388.4) is a `yesNo` decided then, "no" removes it (405.2,
 *   not a Counter); then its modes and targets, as a triggered ability's
 *   (`finalizeModes`, `finalizeTriggerTargets`). Then the newest item's
 *   controller gains Priority (337.4) and it resolves like any ability.
 *
 * Not here: Repeat (820.2, its additional cost issue).
 */

import type { Draft } from "immer";
import { pushPending, removeFromChain, type ChainContext } from "../chain";
import { askDecision, type DecisionContinuation } from "../decision-kinds";
import { InternalEngineError } from "../errors";
import type { CardInstanceId, ChainItem, GameState, Seat } from "../types";
import { evaluateCondition, type BoundValue } from "./evaluate";
import type { ExecutorFrame, StepEnv, StepHandler } from "./interpreter";
import { finalizeModes, modeStepOf } from "./modes";
import type { DoModesStep, DoThisStep, DoThisWhenStep, Step } from "./step";
import {
  finalizeTriggerTargets,
  REFLEXIVE_ITEM,
  targetSpecsOf,
  type FinalizeOutcome,
  type ReflexivePayload,
} from "./targets";

/** The decision continuation of a Reflexive Trigger's "you may" (388.4). */
export const REFLEXIVE_MAY_CONTINUATION = "reflexiveMay";

/* ---------------------------------------------------------------- */
/*  Creating the items (389)                                        */
/* ---------------------------------------------------------------- */

/**
 * The frame a new item that carries its own steps starts with: its source and
 * controller, and what was bound or targeted so far, except the names the
 * item chooses as its own targets.
 */
function carriedFrame(
  source: CardInstanceId | null,
  controller: Seat,
  known: Readonly<Record<string, BoundValue>>,
  program: Step,
  eventBattlefield?: CardInstanceId,
  sourceType?: "spell" | "ability",
): ExecutorFrame {
  const modes = modeStepOf(program)?.modes.map((_, i) => i) ?? [];
  const own = new Set(targetSpecsOf(program, modes).map((spec) => spec.bind));
  const bindings: Record<string, BoundValue> = {};
  for (const [name, value] of Object.entries(known)) {
    if (!own.has(name)) {
      bindings[name] = typeof value === "number" || typeof value === "string" ? value : [...value];
    }
  }
  return {
    source,
    sourceType: sourceType ?? "ability",
    controller,
    bindings,
    targets: {},
    modes: [],
    ...(eventBattlefield === undefined ? {} : { eventBattlefield }),
  };
}

/** What a new item that carries its own steps (a reflexive or delayed trigger) needs. */
export interface CarriedTrigger {
  readonly controller: Seat;
  readonly source: CardInstanceId | null;
  /** The source's definition when the ability was created. */
  readonly defId: string | null;
  readonly step: Step;
  readonly may: boolean;
  /** What the creating effect had bound, readable by the steps (359.3.f.3.a). */
  readonly bindings: Readonly<Record<string, BoundValue>>;
  /** The battlefield the creating effect's triggering event names, if any. */
  readonly eventBattlefield?: CardInstanceId;
  /** Whether the carried steps are a spell's or an ability's, when that matters. */
  readonly sourceType?: "spell" | "ability";
}

/**
 * Add a Pending triggered item that carries its own steps: a Reflexive
 * Trigger (389.1) or a Delayed Trigger (391.2), neither printed on a card.
 * It is finalized like a triggered ability: "you may", modes, targets.
 */
export function pushCarriedTrigger(draft: Draft<GameState>, trigger: CarriedTrigger): void {
  const payload: ReflexivePayload = {
    type: REFLEXIVE_ITEM,
    defId: trigger.defId,
    step: trigger.step,
    ...(trigger.may ? { may: true as const } : {}),
  };
  pushPending(draft, {
    kind: "ability",
    controller: trigger.controller,
    ...(trigger.source === null ? {} : { sourceId: trigger.source }),
    payload: payload as unknown as ChainItem["payload"],
    origin: "triggered",
    frame: carriedFrame(
      trigger.source,
      trigger.controller,
      trigger.bindings,
      trigger.step,
      trigger.eventBattlefield,
      trigger.sourceType,
    ),
  });
}

/** 389.1: add one reflexive item to the chain, Pending. */
function createReflexive(draft: Draft<GameState>, env: StepEnv, step: Step, may: boolean): void {
  const source = env.frame.source;
  pushCarriedTrigger(draft, {
    controller: env.frame.controller,
    source,
    defId: source === null ? null : (draft.cards[source]?.defId ?? null),
    step,
    may,
    bindings: env.evalCtx.bindings,
    ...(env.frame.sourceType === undefined ? {} : { sourceType: env.frame.sourceType }),
    ...(env.frame.eventBattlefield === undefined
      ? {}
      : { eventBattlefield: env.frame.eventBattlefield }),
  });
}

/**
 * 389.2: queue one Reflexive Trigger in `pendingTriggers` so several created
 * together are ordered by their controller (`orderItems`). Falls back to the
 * chain directly when the effect has no source card to name it.
 */
function queueReflexive(draft: Draft<GameState>, env: StepEnv, step: Step, label?: string): void {
  const source = env.frame.source;
  if (source === null) {
    createReflexive(draft, env, step, false);
    return;
  }
  const id = `tr${draft.nextInstance}`;
  draft.nextInstance += 1;
  draft.pendingTriggers.push(
    JSON.parse(
      JSON.stringify({
        id,
        controller: env.frame.controller,
        sourceId: source,
        defId: draft.cards[source]?.defId ?? "",
        abilityId: "reflexive",
        reflexive: {
          step,
          bindings: env.evalCtx.bindings,
          ...(env.frame.sourceType === undefined ? {} : { sourceType: env.frame.sourceType }),
          ...(env.frame.eventBattlefield === undefined
            ? {}
            : { eventBattlefield: env.frame.eventBattlefield }),
          ...(label === undefined ? {} : { label }),
        },
      }),
    ) as Draft<GameState["pendingTriggers"][number]>,
  );
}

/** "Do this (N times): …" (388.1, 388.1.a): N items, in order (389.2). */
const doThisHandler: StepHandler<DoThisStep> = {
  run: (draft, step, env) => {
    const times = step.times ?? 1;
    for (let i = 0; i < times; i += 1) createReflexive(draft, env, step.step, step.may === true);
    return { did: times > 0 };
  },
};

/**
 * "Do the following based on …": each matching branch creates its own
 * Reflexive Trigger (389.1); several at once wait for the controller's order
 * (389.2, `orderItems`).
 */
const doThisWhenHandler: StepHandler<DoThisWhenStep> = {
  run: (draft, step, env) => {
    const state = draft as GameState;
    const matching = step.branches.filter(
      (branch) =>
        branch.condition === undefined || evaluateCondition(state, branch.condition, env.evalCtx),
    );
    if (matching.length === 0) return { did: false };
    if (matching.length === 1) {
      createReflexive(draft, env, matching[0]!.step, false);
      return { did: true };
    }
    for (const branch of matching) queueReflexive(draft, env, branch.step, branch.label);
    return { did: true };
  },
};

/** The `chooseMode` request of a `doModes`: exactly `pick`, or 0 to `upTo`. */
function doModesRequest(step: DoModesStep) {
  const most = typeof step.pick === "number" ? step.pick : step.pick.upTo;
  const pick = step.repeat ? most : Math.min(most, step.modes.length);
  return {
    kind: "chooseMode" as const,
    modes: step.modes.map((_, i) => String(i)),
    pick,
    ...(typeof step.pick === "number" ? {} : { min: 0 }),
    ...(step.repeat ? { repeat: true as const } : {}),
  };
}

/**
 * "Do one / X / up to X of the following" (388.1.b): the controller chooses
 * the modes now; each chosen one becomes an item, in the order written (389.2).
 */
const doModesHandler: StepHandler<DoModesStep> = {
  run: (_draft, step) => ({ ask: doModesRequest(step) }),
  resume: (draft, step, answer, env) => {
    if (!Array.isArray(answer)) throw new InternalEngineError("doModes answers a list");
    const chosen = answer.map((mode) => Number(mode)).sort((a, b) => a - b);
    for (const mode of chosen) {
      const steps = step.modes[mode];
      if (steps === undefined) throw new InternalEngineError(`doModes has no mode ${mode}`);
      createReflexive(draft, env, { kind: "sequence", steps: [...steps] }, false);
    }
    return { did: chosen.length > 0 };
  },
};

/** The step handlers of Reflexive Triggers. */
export const REFLEXIVE_STEP_HANDLERS: Readonly<Record<string, StepHandler>> = Object.freeze({
  doThis: doThisHandler as StepHandler,
  doThisWhen: doThisWhenHandler as StepHandler,
  doModes: doModesHandler as StepHandler,
});

/* ---------------------------------------------------------------- */
/*  The item (388.4, 389)                                           */
/* ---------------------------------------------------------------- */

function payloadOf(item: ChainItem): ReflexivePayload {
  return item.payload as unknown as ReflexivePayload;
}

/**
 * 388.4: before a reflexive item is finalized, its "you may" is a `yesNo`.
 * "ready" when it has none or it was answered "yes"; "waiting" for the answer.
 */
export function prepareReflexive(
  draft: Draft<GameState>,
  item: ChainItem,
  ctx: ChainContext,
): "ready" | "waiting" {
  const payload = payloadOf(item);
  if (!payload.may || payload.decided) return "ready";
  askDecision(
    draft,
    item.controller,
    { kind: "yesNo", yesViable: true },
    REFLEXIVE_MAY_CONTINUATION,
    { item: item.id },
    ctx,
  );
  return "waiting";
}

/** Finalizing a reflexive item: its modes, then its targets, as a triggered ability's (403.2). */
export function finalizeReflexive(
  draft: Draft<GameState>,
  item: Draft<ChainItem>,
  ctx: ChainContext,
): FinalizeOutcome {
  const modes = finalizeModes(draft, item, ctx);
  if (modes === "waiting") return "waiting";
  if (modes === "removed") return "removed";
  return finalizeTriggerTargets(draft, item, ctx);
}

/** 388.4: "yes" lets it finalize; "no" removes it from the chain (405.2, not a Counter). */
const resumeReflexiveMay: DecisionContinuation = (draft, answer, saved, ctx) => {
  const id = (saved as { item?: unknown }).item;
  const item = draft.chain.items.find((candidate) => candidate.id === id);
  if (!item || item.status !== "pending") {
    throw new InternalEngineError(`No Pending reflexive item ${String(id)}`);
  }
  if (answer !== true) {
    removeFromChain(draft, item.id, ctx);
    return;
  }
  item.payload = { ...payloadOf(item as ChainItem), decided: true } as Draft<ChainItem["payload"]>;
};

/** The built-in decision continuations of Reflexive Triggers. */
export const REFLEXIVE_CONTINUATIONS: Readonly<Record<string, DecisionContinuation>> =
  Object.freeze({
    [REFLEXIVE_MAY_CONTINUATION]: resumeReflexiveMay as DecisionContinuation,
  });
