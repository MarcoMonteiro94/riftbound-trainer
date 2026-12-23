/**
 * The effect executor: runs the steps of an effect on the draft, top to
 * bottom (135.2.b, 359.3.d), and stops when one needs a decision (412).
 *
 * The run is a small stack machine whose whole state is plain data
 * (`ExecutorRun`): the frame (source, controller, bindings, targets, chosen
 * modes), the program, a stack of cursors into it and whether the previous
 * instruction was done. To ask, the executor saves the run in the decision
 * (`askDecision`, continuation `EXECUTOR_CONTINUATION`); the answer resumes
 * it where it stopped (`resumeSteps`), so a pending state survives a JSON
 * round trip and replays the same way.
 *
 * The control nodes (`sequence`, `if`, `may`, `chooseMode`, `repeat`,
 * `payToDo`, `ifYouDid`) are the executor's own. Every other kind is an
 * action run by its handler in `EngineRules.stepHandlers`; a kind with no
 * handler is an engine bug. An action that cannot be done (no valid object)
 * reports `did: false` and is skipped without error (359.3.e.6,
 * 359.3.e.10–359.3.e.11); what it bound, even partially or empty, stays
 * bound for the steps after it.
 */

import { current, isDraft, type Draft } from "immer";
import { z } from "zod";
import { askDecision, type DecisionRequest } from "../decision-kinds";
import type { DecisionContext, ResumeContext } from "../decisions";
import { IllegalIntentError, InternalEngineError } from "../errors";
import type {
  CardInstanceId,
  DamageInfo,
  DecisionValue,
  GameEvent,
  GameState,
  Location,
  PendingDecision,
  PlayOrigin,
  PowerSymbol,
  Seat,
} from "../types";
import type { CostExpr } from "./cost";
import {
  evaluateAmount,
  chooserSeats,
  evaluateCondition,
  objectsMatching,
  orderedSeats,
  snapshotAmounts,
  type BoundValue,
  type EvalContext,
} from "./evaluate";
import type {
  ChooseModeStep,
  EachPlayerStep,
  IfStep,
  IfYouDidStep,
  PayToDoStep,
  RepeatStep,
  SequenceStep,
  Step,
} from "./step";
import { KEYWORD_STEP_HANDLERS } from "./keyword-triggers";
import { ATTACHMENT_STEP_HANDLERS } from "./steps/attachments";
import { BOARD_STEP_HANDLERS } from "./steps/board";
import { CHAIN_STEP_HANDLERS } from "./steps/chain";
import { PLAY_CARD_FROM_STEP_HANDLERS } from "./steps/play-card-from";
import { DELAYED_STEP_HANDLERS } from "./delayed";
import { REFLEXIVE_STEP_HANDLERS } from "./reflexive";
import {
  poolPayment,
  RESOURCE_STEP_HANDLERS,
  type ResolutionPayment,
  sourceDomainsOf,
  withoutPoolParts,
} from "./steps/resources";
import { STATUS_STEP_HANDLERS } from "./steps/status";
import { TURN_STEP_HANDLERS } from "./steps/turns";
import { GAME_STEP_HANDLERS } from "./steps/game";
import { ZONE_STEP_HANDLERS } from "./steps/zones";
import { HIDDEN_STEP_HANDLERS } from "./steps/hidden";
import { CHOOSE_NAME_HANDLER } from "./names";
import { TOKEN_STEP_HANDLERS } from "./steps/tokens";
import { TARGET_STEP_HANDLERS } from "./targets";

/* ---------------------------------------------------------------- */
/*  Frame, handlers and context                                     */
/* ---------------------------------------------------------------- */

/** #1422: what a Deal made lethal, with the damage that did it (418.6). */
export interface LethalHit {
  readonly unit: CardInstanceId;
  readonly damage: DamageInfo;
}

/** Who runs the effect and what it already knows. Plain JSON. */
export interface ExecutorFrame {
  /** The object the effect comes from (359.3.f.1); null when there is none. */
  readonly source: CardInstanceId | null;
  /** Whether the effect is a spell or an ability, for source-typed untargetable. */
  readonly sourceType?: "spell" | "ability";
  /** "You": the player who controls the effect and makes its choices (412). */
  readonly controller: Seat;
  /**
   * The player performing the effect when it is not the source's controller
   * ("they may", "that player may"): overrides "you" for choices, costs and
   * controller filters while set.
   */
  readonly actor?: Seat;
  /** What steps bound with `bind`, by name; `{ bound }` reads them. */
  readonly bindings: Readonly<Record<string, BoundValue>>;
  /**
   * The targets chosen when the effect was played or put on the chain, by
   * name. Steps read them as bindings (`{ bound: name }`).
   */
  readonly targets: Readonly<Record<string, readonly CardInstanceId[]>>;
  /**
   * 355.4: the Move Destinations chosen with them (`destinations.ts`), by the
   * units that Move: `"base"`, a battlefield card, or `""` when there was none.
   */
  readonly destinations?: Readonly<Record<string, string>>;
  /**
   * The modes chosen for the effect's `chooseMode` (355.3), as indices into
   * its `modes`. The choice is made beforehand; here they are executed. One
   * `chooseMode` per effect: every `chooseMode` node reads this list.
   */
  readonly modes: readonly number[];
  /**
   * 820.2: the modes of each additional execution of a [Repeat], chosen as the
   * spell is played (`[0]` is the second execution). Its targets are in
   * `targets`, under `executionBind(bind, execution)`.
   */
  readonly repeatModes?: readonly (readonly number[])[];
  /**
   * 359.3.e.7: the targets (names in `targets`) of which none is still legal
   * as the effect begins resolving. An action that reads one is not executed
   * (it is skipped like an impossible step, 359.3.e.6).
   */
  readonly invalid?: readonly string[];
  /**
   * 355.14.e: how a `split` step divided its amount among its targets, by the
   * step's `bind`: target → amount.
   */
  readonly splits?: Readonly<Record<string, Readonly<Record<string, number>>>>;
  /** The printed additional costs the play paid (`paidAdditional`, 356.2). */
  readonly paidAdditional?: readonly string[];
  /** Locations bound by steps (`bindFrom`, `captureLocation`), for move destinations. */
  readonly locations?: Readonly<Record<string, Location>>;
  /** Location of each banished card, by binding name and card id (`bindLocations`). */
  readonly cardLocations?: Readonly<Record<string, Readonly<Record<string, Location>>>>;
  /** The source's Location when it triggered or left the board (`here` fallback). */
  readonly sourceLocation?: Location;
  /** The origin and destination of a `unitMoved` event that triggered the effect. */
  readonly eventFrom?: Location;
  readonly eventTo?: Location;
  /** The player the triggering event is about ("they draw 1"). */
  readonly eventPlayer?: Seat;
  /** The battlefield the triggering event names (a Score, a Combat, a Showdown). */
  readonly eventBattlefield?: CardInstanceId;
  /** Where the triggering card was played from, kept when the effect reads `playOrigin`. */
  readonly eventOrigin?: PlayOrigin;
  /** The game object whose Linked Abilities set (394–398) this effect reads. */
  readonly linkSource?: CardInstanceId;
  /** 811.1.d: played from face down, choices stay at this battlefield. */
  readonly hiddenAt?: CardInstanceId;
  /** 359.3: dynamic values fixed when this effect began resolving, by `snapshotKey`. */
  readonly snapshots?: Readonly<Record<string, number>>;
  /**
   * #1422: for each `bindLethal` name, the units that Deal made lethal and the
   * damage that did it. The "If this kills it" condition waits for the Cleanup
   * to decide whether each one dies or a replacement saves it.
   */
  readonly lethal?: Readonly<Record<string, readonly LethalHit[]>>;
}

/** The minimum an action step looks like: a kind, and a name for its result. */
export interface ActionStep {
  readonly kind: string;
  readonly bind?: string;
  /** The second name some actions bind: the objects they dealt lethal damage to (`deal`, #148). */
  readonly bindLethal?: string;
}

/**
 * What an action did: `did` tells the next `ifYouDid` (359.3.e.14); `value`
 * is what `bind` records (the objects it acted on, a count). Or a decision to
 * ask: the executor asks, saves the run and calls the handler's `resume` with
 * the answer and `memo`, the handler's own plain data (which question this
 * is, what an earlier answer was). The seat defaults to the controller.
 */
export type StepOutcome =
  | {
      readonly did: boolean;
      readonly value?: BoundValue;
      /**
       * Other names the step binds, by name (the step's own `bindLethal`): they
       * are written even when the step does less than it says (359.3.e.11).
       */
      readonly binds?: Readonly<Record<string, BoundValue>>;
      /** #1422: the lethal hits a Deal bound in `bindLethal`. */
      readonly lethal?: Readonly<Record<string, readonly LethalHit[]>>;
      /** A division of an amount among objects (355.14.e), kept in `frame.splits[bind]`. */
      readonly split?: Readonly<Record<string, number>>;
      /** Locations a step binds (`bindFrom` of a move). */
      readonly locations?: Readonly<Record<string, Location>>;
      /** Per-card Locations a step binds (`bindLocations`). */
      readonly cardLocations?: Readonly<Record<string, Readonly<Record<string, Location>>>>;
      /**
       * The targets, modes and bindings of the next execution of a [Repeat]
       * (820.1.d): they replace the frame's, with what is `invalid` among them.
       */
      readonly remodes?: readonly number[];
      readonly retarget?: Readonly<Record<string, readonly CardInstanceId[]>>;
      readonly invalid?: readonly string[];
      readonly redestinations?: Readonly<Record<string, string>>;
      readonly rebind?: Readonly<Record<string, BoundValue>>;
    }
  | {
      readonly ask: DecisionRequest;
      readonly seat?: Seat;
      readonly memo?: DecisionValue;
    };

/** What an action handler sees besides the draft and its step. */
export interface StepEnv {
  /** A snapshot of the frame now, with the bindings so far. */
  readonly frame: ExecutorFrame;
  /** For `evaluateCondition`, `objectsMatching`, `evaluateAmount`. */
  readonly evalCtx: EvalContext;
  /** Where the handler pushes its events. */
  readonly ctx: ExecutorContext;
}

/** Runs one kind of action step. */
export interface StepHandler<S extends ActionStep = ActionStep> {
  run(draft: Draft<GameState>, step: S, env: StepEnv): StepOutcome;
  /**
   * Continues after the decision `run` (or an earlier `resume`) asked for,
   * with the checked answer and the `memo` of that ask (null without one).
   */
  resume?(
    draft: Draft<GameState>,
    step: S,
    answer: DecisionValue,
    env: StepEnv,
    memo: DecisionValue,
  ): StepOutcome;
}

/**
 * Pays the cost inside an instruction ("[do X] to [do Y]", 204.3). `pay`
 * returns how much was paid when the cost is `payAny`; the executor binds it
 * under `payAny.bind` (0 when nothing is returned).
 */
export interface CostPayer {
  canPay(state: GameState, cost: CostExpr, payer: Seat, env: StepEnv): boolean;
  pay(draft: Draft<GameState>, cost: CostExpr, payer: Seat, env: StepEnv): number | void;
  /**
   * The most a `payAny` cost can take on top of its other parts, when this
   * payer lets the player choose the amount (204.3, "pay any amount"): the
   * executor asks a `chooseNumber` from 0 to it and pays the chosen amount
   * through `pay` as a fixed part. Absent, or null for this cost: the player
   * only says yes or no, and `pay` returns the amount.
   */
  maxAny?(state: GameState, cost: CostExpr, payer: Seat, env: StepEnv): number | null;
}

/** `cost` with its `payAny` paid as `amount` more of what it names. */
export function withPaidAny(cost: CostExpr, amount: number): CostExpr {
  const { payAny, ...rest } = cost;
  if (!payAny) return cost;
  if (payAny.of === "energy") return { ...rest, energy: (rest.energy ?? 0) + amount };
  const symbols = Array<PowerSymbol>(amount).fill("A");
  return { ...rest, power: [...(rest.power ?? []), ...symbols] };
}

/** A cost with no part (an empty cost is free, 201). */
export function isFreeCost(cost: CostExpr): boolean {
  return Object.values(cost).every((part) => part === undefined);
}

/** Until costs are paid by the rules: only an empty cost can be paid. */
export const FREE_COSTS_ONLY: CostPayer = Object.freeze<CostPayer>({
  canPay: (_state, cost) => isFreeCost(cost),
  pay: (_draft, cost) => {
    if (!isFreeCost(cost)) throw new InternalEngineError("No cost payer for a non-empty cost");
  },
});

/** The built-in action handlers; each step issue adds its own. */
export const STEP_HANDLERS: Readonly<Record<string, StepHandler>> = Object.freeze({
  ...STATUS_STEP_HANDLERS,
  ...ZONE_STEP_HANDLERS,
  ...HIDDEN_STEP_HANDLERS,
  ...CHOOSE_NAME_HANDLER,
  ...TARGET_STEP_HANDLERS,
  ...RESOURCE_STEP_HANDLERS,
  ...CHAIN_STEP_HANDLERS,
  ...PLAY_CARD_FROM_STEP_HANDLERS,
  ...ATTACHMENT_STEP_HANDLERS,
  ...REFLEXIVE_STEP_HANDLERS,
  ...KEYWORD_STEP_HANDLERS,
  ...DELAYED_STEP_HANDLERS,
  ...TOKEN_STEP_HANDLERS,
  ...BOARD_STEP_HANDLERS,
  ...TURN_STEP_HANDLERS,
  ...GAME_STEP_HANDLERS,
});

/** The `EngineRules.decisionContinuations` entry that resumes the executor. */
export const EXECUTOR_CONTINUATION = "dslExecutor";

/**
 * The rules, `defs` and the events list, as for any decision. `replacementSteps`
 * marks the instructions a replacement runs: their decisions go through
 * `ReplacementRuntime.stepDecision` so the intent can ask and replay them.
 */
export interface ExecutorContext extends DecisionContext {
  readonly replacementSteps?: true;
}

export interface RunResult {
  /** The events this call produced (also pushed to `ctx.events`). */
  readonly events: readonly GameEvent[];
  /** The decision the effect waits on; absent when it ran to the end. */
  readonly suspended?: PendingDecision;
}

/* ---------------------------------------------------------------- */
/*  The run                                                         */
/* ---------------------------------------------------------------- */

/** A key into the program: an object field or an array index. */
type PathKey = string | number;

/** Where the machine is. The top cursor runs next. */
type Cursor =
  /** Execute the node at `path`. */
  | { at: "exec"; path: PathKey[] }
  /** A `sequence` whose step `next` runs next. */
  | { at: "seq"; path: PathKey[]; next: number }
  /** A `repeat` that has started `done` of its `times` iterations (820.1.d.1). */
  | { at: "repeat"; path: PathKey[]; done: number; times: number }
  /** An `eachPlayer` on seat `index` of `seats`. */
  | {
      at: "each";
      path: PathKey[];
      seats: Seat[];
      index: number;
      actorBefore?: Seat;
      any: boolean;
      did: Seat[];
    };

/** The node a decision was asked for, and why. */
interface Waiting {
  readonly path: PathKey[];
  readonly on: "may" | "payToDo" | "payAny" | "action";
  /** The handler's `memo`, for an action. */
  readonly memo: DecisionValue;
}

/** The whole state of an effect being executed. Plain JSON, saved in the decision. */
export interface ExecutorRun {
  frame: {
    source: CardInstanceId | null;
    sourceType?: "spell" | "ability";
    controller: Seat;
    actor?: Seat;
    bindings: Record<string, BoundValue>;
    targets: Record<string, CardInstanceId[]>;
    destinations?: Record<string, string>;
    modes: number[];
    invalid?: string[];
    splits?: Record<string, Record<string, number>>;
    paidAdditional?: string[];
    locations?: Record<string, Location>;
    cardLocations?: Record<string, Record<string, Location>>;
    sourceLocation?: Location;
    eventFrom?: Location;
    eventTo?: Location;
    eventPlayer?: Seat;
    eventBattlefield?: CardInstanceId;
    linkSource?: CardInstanceId;
    hiddenAt?: CardInstanceId;
    snapshots?: Record<string, number>;
    lethal?: Record<string, readonly LethalHit[]>;
  };
  /** The effect's steps, as one `sequence`. */
  program: Step;
  stack: Cursor[];
  /** Whether the previous instruction was done (359.3.e.14). */
  did: boolean;
  waiting: Waiting | null;
}

const pathSchema = z.array(z.union([z.string(), z.number().int().nonnegative()]));
const idsSchema = z.array(z.string());
const locationSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("base"), seat: z.enum(["p1", "p2"]) }),
  z.object({ kind: z.literal("battlefield"), id: z.string() }),
]);
const runSchema = z.object({
  frame: z.object({
    source: z.string().nullable(),
    sourceType: z.enum(["spell", "ability"]).optional(),
    controller: z.enum(["p1", "p2"]),
    actor: z.enum(["p1", "p2"]).optional(),
    bindings: z.record(z.string(), z.union([idsSchema, z.number(), z.string()])),
    targets: z.record(z.string(), idsSchema),
    destinations: z.record(z.string(), z.string()).optional(),
    modes: z.array(z.number().int().nonnegative()),
    invalid: z.array(z.string()).optional(),
    splits: z.record(z.string(), z.record(z.string(), z.number().int())).optional(),
    paidAdditional: z.array(z.string()).optional(),
    locations: z.record(z.string(), locationSchema).optional(),
    cardLocations: z.record(z.string(), z.record(z.string(), locationSchema)).optional(),
    sourceLocation: locationSchema.optional(),
    eventFrom: locationSchema.optional(),
    eventTo: locationSchema.optional(),
    eventPlayer: z.enum(["p1", "p2"]).optional(),
    eventBattlefield: z.string().optional(),
    eventOrigin: z
      .enum(["hand", "championZone", "facedown", "trash", "banishment", "mainDeck"])
      .optional(),
    linkSource: z.string().optional(),
    hiddenAt: z.string().optional(),
    snapshots: z.record(z.string(), z.number()).optional(),
    lethal: z
      .record(
        z.string(),
        z.array(
          z.object({
            unit: z.string(),
            damage: z.object({
              source: z.string().nullable(),
              sources: z.array(z.string()).optional(),
              responsible: z.enum(["p1", "p2"]),
              combat: z.boolean(),
              sourceType: z.enum(["spell", "ability"]).optional(),
            }),
          }),
        ),
      )
      .optional(),
  }),
  program: z.object({ kind: z.literal("sequence") }).passthrough(),
  stack: z.array(
    z.discriminatedUnion("at", [
      z.object({ at: z.literal("exec"), path: pathSchema }),
      z.object({ at: z.literal("seq"), path: pathSchema, next: z.number().int().nonnegative() }),
      z.object({
        at: z.literal("repeat"),
        path: pathSchema,
        done: z.number().int().nonnegative(),
        times: z.number().int().nonnegative(),
      }),
      z.object({
        at: z.literal("each"),
        path: pathSchema,
        seats: z.array(z.enum(["p1", "p2"])),
        index: z.number().int().nonnegative(),
        actorBefore: z.enum(["p1", "p2"]).optional(),
        any: z.boolean(),
        did: z.array(z.enum(["p1", "p2"])),
      }),
    ]),
  ),
  did: z.boolean(),
  waiting: z
    .object({
      path: pathSchema,
      on: z.enum(["may", "payToDo", "payAny", "action"]),
      memo: z.custom<DecisionValue>((value) => value !== undefined),
    })
    .nullable(),
});

/** Upper bound on nodes one call runs; a well-formed effect never reaches it. */
const MAX_NODES = 10_000;

function stepAt(run: ExecutorRun, path: readonly PathKey[]): Step {
  let node: unknown = run.program;
  for (const key of path) {
    node =
      node !== null && typeof node === "object" && Object.hasOwn(node, key)
        ? (node as Record<PathKey, unknown>)[key]
        : undefined;
  }
  if (node === null || typeof node !== "object" || typeof (node as Step).kind !== "string") {
    throw new InternalEngineError(`No step at ${path.join(".") || "the root"}`);
  }
  return node as Step;
}

/** The player performing the effect: its actor when set, else its controller. */
export function actingSeat(frame: Pick<ExecutorFrame, "controller" | "actor">): Seat {
  return frame.actor ?? frame.controller;
}

function envForFrame(snapshot: ExecutorFrame, ctx: ExecutorContext): StepEnv {
  const controller = actingSeat(snapshot);
  const frame: ExecutorFrame = { ...snapshot, controller };
  return {
    frame,
    evalCtx: {
      defs: ctx.defs,
      rules: ctx.rules,
      source: frame.source,
      ...(frame.sourceType === undefined ? {} : { sourceType: frame.sourceType }),
      controller,
      // Targets are read like bindings; a step's own binding wins.
      bindings: { ...frame.targets, ...frame.bindings },
      ...(frame.paidAdditional === undefined ? {} : { paidAdditional: frame.paidAdditional }),
      ...(frame.sourceLocation === undefined ? {} : { sourceLocation: frame.sourceLocation }),
      ...(frame.eventPlayer === undefined ? {} : { eventPlayer: frame.eventPlayer }),
      ...(frame.eventBattlefield === undefined ? {} : { eventBattlefield: frame.eventBattlefield }),
      ...(frame.eventFrom === undefined ? {} : { eventFrom: frame.eventFrom }),
      ...(frame.eventTo === undefined ? {} : { eventTo: frame.eventTo }),
      ...(frame.eventOrigin === undefined ? {} : { eventOrigin: frame.eventOrigin }),
      ...(frame.snapshots === undefined ? {} : { snapshots: frame.snapshots }),
      ...(frame.hiddenAt === undefined ? {} : { hiddenAt: frame.hiddenAt }),
    },
    ctx,
  };
}

function envOf(run: ExecutorRun, ctx: ExecutorContext): StepEnv {
  // A snapshot: what a handler keeps does not change with later steps.
  const snapshot = JSON.parse(JSON.stringify(run.frame)) as ExecutorFrame;
  return envForFrame(snapshot, ctx);
}

function handlerOf(kind: string, ctx: ExecutorContext): StepHandler {
  const handlers = ctx.rules.stepHandlers;
  const handler = Object.hasOwn(handlers, kind) ? handlers[kind] : undefined;
  if (!handler) throw new InternalEngineError(`No step handler for ${kind}`);
  return handler;
}

/**
 * Where `resumeSteps` leaves an answer the engine made on its own (one legal
 * answer) while `ask` is still on the stack, so the run goes on in the same
 * loop instead of recursing. It travels on the context object `askDecision`
 * hands to the continuation, never in module state.
 */
const INLINE = Symbol("executorInlineAnswer");

interface InlineBox {
  answered: boolean;
  answer: DecisionValue;
}

type InlineContext = ExecutorContext & { readonly [INLINE]?: InlineBox };

/**
 * Ask for `request`, saving the run. False: the run stops, the decision waits
 * in the state. True: the engine answered at once and the run went on past
 * the node that asked (or stopped again: then the decision is pending).
 */
function ask(
  draft: Draft<GameState>,
  run: ExecutorRun,
  seat: Seat,
  request: DecisionRequest,
  waiting: Waiting,
  ctx: ExecutorContext,
): boolean {
  run.waiting = waiting;
  if (ctx.replacementSteps === true) {
    const decide = ctx.rules.replacementRuntime?.stepDecision;
    if (decide === undefined) {
      throw new InternalEngineError(
        "A replacement instruction asked for a decision without a replay",
      );
    }
    const value = decide(seat, request, draft);
    run.waiting = null;
    return answer(draft, run, waiting, value, ctx);
  }
  const box: InlineBox = { answered: false, answer: null };
  const asking: InlineContext = { ...ctx, [INLINE]: box };
  askDecision(draft, seat, request, EXECUTOR_CONTINUATION, run as unknown as DecisionValue, asking);
  run.waiting = null;
  if (!box.answered) return false;
  return answer(draft, run, waiting, box.answer, ctx);
}

/**
 * An action's request, as the kinds accept it: "choose N" among fewer than N
 * chooses them all (359.3.e.11). With nothing to choose or order, the answer
 * is the empty list and no decision is asked (null).
 */
function normalized(request: DecisionRequest): DecisionRequest | null {
  if (request.kind === "chooseObjects") {
    if (request.options.length === 0) return null;
    return { ...request, min: Math.min(request.min, request.options.length) };
  }
  if (request.kind === "orderItems" && request.items.length === 0) return null;
  return request;
}

/** Record an action's outcome, or ask for its decision. False: stop here. */
function settle(
  draft: Draft<GameState>,
  run: ExecutorRun,
  path: PathKey[],
  first: StepOutcome,
  ctx: ExecutorContext,
): boolean {
  const step = stepAt(run, path) as ActionStep;
  let outcome = first;
  while ("ask" in outcome) {
    const memo = outcome.memo ?? null;
    const request = normalized(outcome.ask);
    if (request !== null) {
      const seat = outcome.seat ?? actingSeat(run.frame);
      return ask(draft, run, seat, request, { path, on: "action", memo }, ctx);
    }
    outcome = resumeAction(draft, run, step, [], memo, ctx);
  }
  run.did = outcome.did;
  if (outcome.remodes !== undefined) run.frame.modes = [...outcome.remodes];
  if (outcome.retarget !== undefined) {
    run.frame.targets = Object.fromEntries(
      Object.entries(outcome.retarget).map(([bind, ids]) => [bind, [...ids]]),
    );
    delete run.frame.invalid;
    delete run.frame.destinations;
  }
  if (outcome.redestinations !== undefined) {
    run.frame.destinations = { ...outcome.redestinations };
  }
  if (outcome.invalid !== undefined) run.frame.invalid = [...outcome.invalid];
  if (outcome.rebind !== undefined) {
    run.frame.bindings = Object.fromEntries(
      Object.entries(outcome.rebind).map(([name, value]) => [name, copyValue(value)]),
    );
  }
  for (const [name, value] of Object.entries(outcome.binds ?? {})) {
    run.frame.bindings[name] = copyValue(value);
  }
  if (outcome.lethal !== undefined) {
    run.frame.lethal = { ...run.frame.lethal, ...outcome.lethal };
  }
  if (outcome.locations !== undefined) {
    run.frame.locations = { ...run.frame.locations, ...outcome.locations };
  }
  if (outcome.cardLocations !== undefined) {
    run.frame.cardLocations = { ...run.frame.cardLocations, ...outcome.cardLocations };
  }
  if (step.bind !== undefined) {
    // An impossible or partial step still binds what it did (359.3.e.11).
    run.frame.bindings[step.bind] = copyValue(outcome.value ?? []);
    if (outcome.split !== undefined) {
      run.frame.splits = { ...run.frame.splits, [step.bind]: { ...outcome.split } };
    }
  }
  return true;
}

/** Whether `value` reads (`{ bound }`) one of `names`. */
function readsAny(value: unknown, names: ReadonlySet<string>): boolean {
  if (Array.isArray(value)) return value.some((item) => readsAny(item, names));
  if (typeof value !== "object" || value === null) return false;
  return Object.entries(value).some(([key, child]) =>
    key === "bound" && typeof child === "string" ? names.has(child) : readsAny(child, names),
  );
}

/**
 * 359.3.e.7, 359.3.e.14.a: an action on a target that became invalid is not
 * executed (nor a later linked instruction that reads it): it does nothing
 * and binds nothing.
 */
function skipsInvalid(run: ExecutorRun, step: ActionStep): boolean {
  const invalid = run.frame.invalid ?? [];
  if (invalid.length === 0) return false;
  // A target step binds what revalidation left of its targets (359.3.e.8).
  if (step.kind === "choose" || step.kind === "split") return false;
  const { bind: _bind, bindLethal: _lethal, ...reads } = step;
  void _bind;
  void _lethal;
  if (!readsAny(reads, new Set(invalid))) return false;
  run.did = false;
  if (step.bind !== undefined) run.frame.bindings[step.bind] = [];
  if (step.bindLethal !== undefined) {
    run.frame.bindings[step.bindLethal] = [];
    run.frame.lethal = { ...run.frame.lethal, [step.bindLethal]: [] };
  }
  return true;
}

function copyValue(value: BoundValue): BoundValue {
  return typeof value === "number" || typeof value === "string" ? value : [...value];
}

function resumeAction(
  draft: Draft<GameState>,
  run: ExecutorRun,
  step: ActionStep,
  answer: DecisionValue,
  memo: DecisionValue,
  ctx: ExecutorContext,
): StepOutcome {
  const handler = handlerOf(step.kind, ctx);
  if (!handler.resume) {
    throw new InternalEngineError(`Step ${step.kind} asked for a decision but cannot resume`);
  }
  return handler.resume(draft, step, answer, envOf(run, ctx), memo);
}

/**
 * Apply `value`, the answer to the node in `waiting`, to the run. False: the
 * run stopped on another decision.
 */
function answer(
  draft: Draft<GameState>,
  run: ExecutorRun,
  waiting: Waiting,
  value: DecisionValue,
  ctx: ExecutorContext,
): boolean {
  const step = stepAt(run, waiting.path);
  switch (waiting.on) {
    case "may":
    case "payToDo":
      // The option's own steps say whether it was done; nothing done is "no".
      run.did = false;
      if (value !== true) return true;
      if (waiting.on === "payToDo") {
        const { cost } = step as PayToDoStep;
        const env = envOf(run, ctx);
        assertPaidFor(draft as GameState, cost, env.frame.controller, env);
        const paid = ctx.rules.costPayer.pay(draft, cost, env.frame.controller, env);
        if (cost.payAny) run.frame.bindings[cost.payAny.bind] = paid ?? 0;
      }
      run.stack.push({ at: "exec", path: [...waiting.path, "step"] });
      return true;
    case "payAny": {
      // 204.3: the chosen amount is paid, then the instruction is done with it.
      const { cost } = step as PayToDoStep;
      const amount = value as number;
      const env = envOf(run, ctx);
      assertPaidFor(draft as GameState, withPaidAny(cost, amount), env.frame.controller, env);
      ctx.rules.costPayer.pay(draft, withPaidAny(cost, amount), env.frame.controller, env);
      run.frame.bindings[cost.payAny!.bind] = amount;
      run.did = false;
      run.stack.push({ at: "exec", path: [...waiting.path, "step"] });
      return true;
    }
    case "action": {
      const outcome = resumeAction(draft, run, step as ActionStep, value, waiting.memo, ctx);
      return settle(draft, run, waiting.path, outcome, ctx);
    }
  }
}

/**
 * #768: an optional effect ("you may …", "you may pay … to …") that starts by
 * choosing objects and has none to choose is not offered: it is skipped, nothing
 * is done (`run.did` false) and `optionalSkipped` goes to the log.
 */
function noValidChoice(
  draft: Draft<GameState>,
  run: ExecutorRun,
  inner: Step,
  ctx: ExecutorContext,
): boolean {
  const first = inner.kind === "sequence" ? inner.steps[0] : inner;
  if (first?.kind !== "choose") return false;
  const count = first.count;
  if (count === "anyNumber" || (typeof count === "object" && "upTo" in count)) return false;
  const env = envOf(run, ctx);
  let none: boolean;
  if (first.when === "resolution") {
    const seats = chooserSeats(draft as GameState, env.evalCtx, first.chooser, first.order);
    none = seats.every(
      (seat) =>
        objectsMatching(
          draft as GameState,
          first.filter,
          { ...env.evalCtx, controller: seat },
          {
            targeting: true,
          },
        ).length === 0,
    );
  } else {
    none = (run.frame.targets[first.bind] ?? []).length === 0;
  }
  if (!none) return false;
  run.did = false;
  ctx.events.push({
    kind: "optionalSkipped",
    seat: actingSeat(run.frame),
    ...(run.frame.source === undefined || run.frame.source === null
      ? {}
      : { source: run.frame.source }),
  });
  return true;
}

/** A "yes" whose Add abilities did not fill the Rune Pool is refused (204.3.a). */
function assertPaidFor(state: GameState, cost: CostExpr, payer: Seat, env: StepEnv): void {
  // A "pay any amount" without a chosen amount is the payer's to read.
  if (cost.payAny !== undefined) return;
  if (env.ctx.rules.costPayer.canPay(state, cost, payer, env)) return;
  throw new IllegalIntentError(
    "cannot_pay_cost",
    "Not enough Energy or Power in the Rune Pool for this cost",
    null,
  );
}

/** 355.3: the chosen modes, checked, in the order they are written. */
function chosenModes(run: ExecutorRun, step: ChooseModeStep): number[] {
  const modes = run.frame.modes;
  const valid =
    modes.length === step.count &&
    new Set(modes).size === modes.length &&
    modes.every((mode) => Number.isInteger(mode) && mode >= 0 && mode < step.modes.length);
  if (!valid) {
    throw new InternalEngineError(
      `chooseMode needs ${step.count} distinct chosen modes of ${step.modes.length}`,
    );
  }
  return [...modes].sort((a, b) => a - b);
}

const YES_NO: DecisionRequest = { kind: "yesNo", yesViable: true };

/** #1422: a deferred "If this kills it" Reflexive Trigger, one per lethal unit. */
function deferLethalThen(
  draft: Draft<GameState>,
  run: ExecutorRun,
  step: IfStep,
  hits: readonly LethalHit[],
): void {
  const then = step.then;
  const inner = then.kind === "doThis" ? then.step : then;
  const may = then.kind === "doThis" && then.may === true;
  const times = then.kind === "doThis" ? (then.times ?? 1) : 1;
  const source = run.frame.source;
  if (source === null) {
    throw new InternalEngineError("A lethal Reflexive Trigger needs a source");
  }
  const bindings: Record<string, BoundValue> = {};
  for (const [name, value] of Object.entries({ ...run.frame.targets, ...run.frame.bindings })) {
    bindings[name] = typeof value === "number" || typeof value === "string" ? value : [...value];
  }
  const reflexive = {
    step: inner,
    ...(may ? { may: true as const } : {}),
    bindings,
    ...(run.frame.sourceType === undefined ? {} : { sourceType: run.frame.sourceType }),
    ...(run.frame.eventBattlefield === undefined
      ? {}
      : { eventBattlefield: run.frame.eventBattlefield }),
  };
  for (const hit of hits) {
    const watch = {
      controller: actingSeat(run.frame),
      sourceId: source,
      defId: draft.cards[source]?.defId ?? null,
      unit: hit.unit,
      damage: {
        ...hit.damage,
        ...(hit.damage.sources === undefined ? {} : { sources: [...hit.damage.sources] }),
      },
      reflexive,
      ...(times === 1 ? {} : { times }),
    };
    draft.pendingKillTriggers = [
      ...(draft.pendingKillTriggers ?? []),
      JSON.parse(JSON.stringify(watch)),
    ] as Draft<GameState>["pendingKillTriggers"];
  }
}

/** Execute the node at `path`. False: the run stopped on a decision. */
function execute(
  draft: Draft<GameState>,
  run: ExecutorRun,
  path: PathKey[],
  ctx: ExecutorContext,
): boolean {
  const step = stepAt(run, path);
  switch (step.kind) {
    case "sequence":
      run.stack.push({ at: "seq", path, next: 0 });
      return true;
    case "if": {
      const { condition, else: otherwise } = step as IfStep;
      if (condition.kind === "dealtLethal" && run.frame.source !== null) {
        const hits = run.frame.lethal?.[condition.bound];
        if (hits !== undefined && hits.length > 0) {
          // 388.2, 388.3: the condition is decided in the Cleanup, when the
          // unit dies or a replacement saves it (370.1.a.1, 429.5.c).
          deferLethalThen(draft, run, step as IfStep, hits);
          run.did = true;
          return true;
        }
      }
      if (evaluateCondition(draft as GameState, condition, envOf(run, ctx).evalCtx)) {
        run.stack.push({ at: "exec", path: [...path, "then"] });
      } else if (otherwise) {
        run.stack.push({ at: "exec", path: [...path, "else"] });
      } else {
        run.did = false;
      }
      return true;
    }
    case "may":
      if (noValidChoice(draft, run, (step as { step: Step }).step, ctx)) return true;
      // 383.3.a.3: decided now, by the controller (or the ability's actor).
      return ask(draft, run, actingSeat(run.frame), YES_NO, { path, on: "may", memo: null }, ctx);
    case "payToDo": {
      // 204.3: paying is the condition for doing; with no way to pay, nothing is done.
      const { cost } = step as PayToDoStep;
      if (noValidChoice(draft, run, (step as PayToDoStep).step, ctx)) return true;
      const env = envOf(run, ctx);
      const payer = ctx.rules.costPayer;
      const actor = actingSeat(run.frame);
      const max =
        cost.payAny === undefined
          ? null
          : (payer.maxAny?.(draft as GameState, cost, actor, env) ?? null);
      // With a chosen amount, the rest of the cost must be payable on its own.
      const due = max === null ? cost : withPaidAny(cost, 0);
      // 430.3: the Energy and Power may still come from runes and other Adds.
      const domains = sourceDomainsOf(draft as GameState, env);
      const state = draft as GameState;
      const fromRunes = payer.canPay(state, withoutPoolParts(due), actor, env)
        ? poolPayment(state, due, actor, domains, ctx.defs, ctx.rules)
        : null;
      // A payer of its own may take the whole cost without any Add.
      const payment: ResolutionPayment | null =
        fromRunes ?? (payer.canPay(state, due, actor, env) ? { payWith: [] } : null);
      if (payment === null) {
        run.did = false;
        return true;
      }
      if (max !== null) {
        // "Pay any amount": the controller names it (0 included).
        return ask(
          draft,
          run,
          actor,
          {
            kind: "chooseNumber",
            min: 0,
            max,
            payAny: {
              of: cost.payAny!.of as "energy" | "power",
              pays: payment.pays ?? {
                cost: { energy: 0, power: [] },
                domains,
                use: { kind: "other" },
              },
            },
          },
          { path, on: "payAny", memo: null },
          ctx,
        );
      }
      const request: DecisionRequest = {
        kind: "yesNo",
        yesViable: true,
        ...(payment.pays && { pays: payment.pays }),
      };
      return ask(draft, run, actor, request, { path, on: "payToDo", memo: null }, ctx);
    }
    case "chooseMode": {
      const modes = chosenModes(run, step as ChooseModeStep);
      for (const mode of modes.reverse()) {
        run.stack.push({ at: "exec", path: [...path, "modes", mode] });
      }
      return true;
    }
    case "eachPlayer": {
      const each = step as EachPlayerStep;
      const actor = actingSeat(run.frame);
      run.stack.push({
        at: "each",
        path,
        seats: orderedSeats(draft as GameState, actor, each.order),
        index: 0,
        ...(run.frame.actor === undefined ? {} : { actorBefore: run.frame.actor }),
        any: false,
        did: [],
      });
      return true;
    }
    case "repeat": {
      const { times: amount } = step as RepeatStep;
      const times = evaluateAmount(draft as GameState, amount, envOf(run, ctx).evalCtx);
      if (!Number.isInteger(times) || times < 0) {
        throw new InternalEngineError(`repeat needs a whole number of times, not ${times}`);
      }
      run.did = false;
      run.stack.push({ at: "repeat", path, done: 0, times });
      return true;
    }
    case "ifYouDid": {
      // 359.3.e.14: only if the previous instruction was done, or if the play
      // paid the additional cost it names (`additional`).
      const linked = step as IfYouDidStep;
      const did =
        linked.additional === undefined
          ? run.did
          : (run.frame.paidAdditional ?? []).includes(linked.additional);
      if (did) run.stack.push({ at: "exec", path: [...path, "then"] });
      else if (linked.else) run.stack.push({ at: "exec", path: [...path, "else"] });
      else run.did = false;
      return true;
    }
    default: {
      // Actions, and the control nodes whose issues register them as handlers
      // (`doThis`, `doModes`: `reflexive.ts`; `createDelayed`: `delayed.ts`).
      if (skipsInvalid(run, step as ActionStep)) return true;
      const handler = handlerOf(step.kind, ctx);
      const outcome = handler.run(draft, step as ActionStep, envOf(run, ctx));
      return settle(draft, run, path, outcome, ctx);
    }
  }
}

/**
 * Run until the stack is empty (true) or a decision stops it (false). Nothing
 * runs once the game is over (195–196).
 */
function drive(draft: Draft<GameState>, run: ExecutorRun, ctx: ExecutorContext): boolean {
  for (let count = 0; count < MAX_NODES; count += 1) {
    if (draft.status.kind === "finished") return true;
    const top = run.stack[run.stack.length - 1];
    if (top === undefined) return true;
    switch (top.at) {
      case "seq": {
        const { steps } = stepAt(run, top.path) as SequenceStep;
        if (top.next >= steps.length) {
          run.stack.pop();
        } else {
          run.stack.push({ at: "exec", path: [...top.path, "steps", top.next] });
          top.next += 1;
        }
        break;
      }
      case "repeat":
        if (top.done >= top.times) {
          run.stack.pop();
        } else {
          top.done += 1;
          run.stack.push({ at: "exec", path: [...top.path, "step"] });
        }
        break;
      case "each": {
        // The `did` of the iteration that just ended, before the next one runs.
        if (top.index > 0) {
          top.any = top.any || run.did;
          const doneSeat = top.seats[top.index - 1];
          if (run.did && doneSeat !== undefined && !top.did.includes(doneSeat)) {
            top.did.push(doneSeat);
          }
        }
        if (top.index >= top.seats.length) {
          if (top.actorBefore === undefined) delete run.frame.actor;
          else run.frame.actor = top.actorBefore;
          run.did = top.any;
          const bind = (stepAt(run, top.path) as EachPlayerStep).bind;
          if (bind !== undefined) {
            run.frame.bindings[bind] = [...top.did] as unknown as CardInstanceId[];
          }
          run.stack.pop();
        } else {
          run.frame.actor = top.seats[top.index]!;
          top.index += 1;
          run.stack.push({ at: "exec", path: [...top.path, "step"] });
        }
        break;
      }
      case "exec":
        run.stack.pop();
        if (!execute(draft, run, top.path, ctx)) return false;
        break;
    }
  }
  throw new InternalEngineError("The effect did not terminate");
}

/**
 * Execute `steps` for `frame` on the draft. Returns the events produced and,
 * when the effect stopped on a decision, that decision: the rest runs when it
 * is answered (`decide`), through `EXECUTOR_CONTINUATION`.
 */
export function runSteps(
  draft: Draft<GameState>,
  frame: ExecutorFrame,
  steps: readonly Step[],
  ctx: ExecutorContext,
): RunResult {
  const program = { kind: "sequence" as const, steps };
  const snapshots =
    frame.snapshots ??
    snapshotAmounts(draft as GameState, program, envForFrame(frame, ctx).evalCtx);
  const run = JSON.parse(
    JSON.stringify({
      frame: { ...frame, snapshots },
      program,
      stack: [{ at: "exec", path: [] }],
      did: false,
      waiting: null,
    }),
  ) as ExecutorRun;
  const from = ctx.events.length;
  const completed = drive(draft, run, ctx);
  const events = ctx.events.slice(from);
  const pending = draft.pendingDecision;
  if (completed || pending === null) return { events };
  // A plain copy: the draft dies with its producer.
  return { events, suspended: (isDraft(pending) ? current(pending) : pending) as PendingDecision };
}

/**
 * The continuation of every decision the executor asks (`decisionContinuations`):
 * restores the run saved in the decision, applies the answer to the node that
 * asked and runs on. An answer the engine made on its own, while the executor
 * is still asking, goes back to `ask` instead.
 */
export function resumeSteps(
  draft: Draft<GameState>,
  value: DecisionValue,
  saved: DecisionValue,
  ctx: ResumeContext,
): void {
  const box = (ctx as ResumeContext & { readonly [INLINE]?: InlineBox })[INLINE];
  if (box !== undefined && !box.answered) {
    box.answered = true;
    box.answer = value;
    return;
  }
  const parsed = runSchema.safeParse(saved);
  if (!parsed.success || parsed.data.waiting === null) {
    throw new InternalEngineError("Malformed executor frame");
  }
  const run = JSON.parse(JSON.stringify(parsed.data)) as ExecutorRun;
  const waiting = run.waiting!;
  run.waiting = null;
  if (answer(draft, run, waiting, value, ctx)) drive(draft, run, ctx);
}

/** The built-in decision continuations: the executor's. */
export const DECISION_CONTINUATIONS = Object.freeze({
  [EXECUTOR_CONTINUATION]: resumeSteps,
});
