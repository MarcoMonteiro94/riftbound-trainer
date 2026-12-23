/** Create a token directly at a Location (440), or queue a token to be played (420). */
import type { Draft } from "immer";
import type { DecisionValue } from "../../types";
import { InternalEngineError } from "../../errors";
import { perform, type ExecutedEvent } from "../../replacement";
import type { CardInstanceId, GameState, Location, Seat } from "../../types";
import { playLocationBlocked, tokenPlayLocations } from "../../locations";
import { locateCard, mintInstanceId } from "../../zones";
import type { Amount } from "../amount";
import type { CopyDuration } from "../duration";
import { evaluateAmount, seatOfPlayer } from "../evaluate";
import type { PlayerExpr } from "../condition";
import type { StepEnv, StepHandler, StepOutcome } from "../interpreter";
import { boardObjects, type ObjectRef } from "./status";
import { copyUnitTraits, grantTokenKeywords, tokenDefinitionId } from "../token";
import type { KeywordInstance } from "../keyword";

interface TokenInstruction {
  readonly token: string;
  readonly count: Amount;
  /**
   * `"chosen"`: the card prints no Location ("play N unit tokens"): whoever plays them picks the
   * Location of each in turn (420.2), among those a unit they play could go to (355.2,
   * 185.2.a). The two Bomb scripts that use it for a gear ("to a battlefield") keep the Base
   * and the controlled battlefields.
   */
  readonly location:
    | Location
    | "base"
    | "here"
    | "chosen"
    | "chosenBattlefield"
    | "eventBattlefield"
    /** The origin/destination of the `unitMoved` event that triggered the effect ("there"). */
    | { readonly eventLocation: "from" | "to" }
    /** The battlefield a previous step bound ("to that battlefield"). */
    | { readonly bound: string };
  /** Who plays the token ("they play a token"): relative to the effect's controller; default acting seat. */
  readonly actor?: PlayerExpr;
  readonly exhausted?: boolean;
  readonly copyFrom?: ObjectRef;
  readonly keywords?: readonly KeywordInstance[];
}

export interface PlayTokenStep extends TokenInstruction {
  readonly kind: "playToken";
  /** Binds the ids of the tokens queued to be played, for a later step to read. */
  readonly bind?: string;
}

export interface CreateTokenStep extends TokenInstruction {
  readonly kind: "createToken";
  readonly bind?: string;
}

/** 446: make each target unit become a copy of another unit on the board. */
export interface CopyTraitsStep {
  readonly kind: "copyTraits";
  readonly target: ObjectRef;
  readonly from: ObjectRef;
  /** Absent: the copy is permanent (446); with one, the original definition is restored. */
  readonly duration?: CopyDuration;
  readonly bind?: string;
}

declare module "../step" {
  interface StepKinds {
    playToken: PlayTokenStep;
    createToken: CreateTokenStep;
    copyTraits: CopyTraitsStep;
  }
}

function destination(
  state: GameState,
  step: TokenInstruction,
  env: StepEnv,
  controller: Seat,
): Location | null {
  const { source } = env.frame;
  if (step.location === "base" || step.location === "chosen") {
    return { kind: "base", seat: controller };
  }
  if (step.location === "chosenBattlefield") return null;
  if (step.location === "eventBattlefield") {
    const battlefield = env.frame.eventBattlefield ?? env.evalCtx.eventBattlefield;
    return battlefield === undefined ? null : { kind: "battlefield", id: battlefield };
  }
  if (typeof step.location === "object" && "eventLocation" in step.location) {
    return (
      (step.location.eventLocation === "from" ? env.frame.eventFrom : env.frame.eventTo) ?? null
    );
  }
  if (typeof step.location === "object" && "bound" in step.location) {
    const value = env.evalCtx.bindings[step.location.bound];
    if (value === undefined) {
      throw new InternalEngineError(`"${step.location.bound}" is not bound`);
    }
    const candidates = typeof value === "number" || typeof value === "string" ? [] : value;
    const battlefield = candidates.find((id) => state.battlefields.some((bf) => bf.card === id));
    return battlefield === undefined ? null : { kind: "battlefield", id: battlefield };
  }
  if (typeof step.location === "object") return step.location;
  if (step.location !== "here") return step.location;
  const from = source === null ? null : locateCard(state, source);
  if (from?.zone === "base") return { kind: "base", seat: controller };
  if (from?.zone === "battlefield" || from?.zone === "battlefieldCard") {
    return { kind: "battlefield", id: state.battlefields[from.battlefield]!.card };
  }
  return null;
}

interface Plan {
  readonly defId: string;
  readonly type: "unit" | "gear";
  readonly count: number;
  readonly exhausted: boolean;
  readonly model: ReturnType<typeof boardObjects>[number] | undefined;
}

/** O `actor` é `controllerOf` de um bind que ficou vazio. */
function actorReadsEmptyBind(step: TokenInstruction, env: StepEnv): boolean {
  const actor = step.actor;
  if (actor === undefined || typeof actor !== "object" || !("controllerOf" in actor)) return false;
  const value = env.evalCtx.bindings[actor.controllerOf.bound];
  return Array.isArray(value) && value.length === 0;
}

function tokenController(state: GameState, step: TokenInstruction, env: StepEnv): Seat {
  return step.actor === undefined
    ? env.frame.controller
    : seatOfPlayer(state, env.evalCtx, step.actor, env.ctx.events);
}

function plan(draft: Draft<GameState>, step: TokenInstruction, env: StepEnv): Plan {
  const defId = tokenDefinitionId(step.token);
  const def = Object.hasOwn(env.ctx.defs, defId) ? env.ctx.defs[defId] : undefined;
  if (def?.type !== "unit" && def?.type !== "gear") {
    throw new InternalEngineError(`No unit or gear token definition for ${step.token}`);
  }
  const count = evaluateAmount(draft as GameState, step.count, env.evalCtx);
  if (!Number.isSafeInteger(count) || count < 0 || count > 1000) {
    throw new InternalEngineError("Token count must be a whole number from 0 to 1000");
  }
  const models =
    step.copyFrom === undefined ? [] : boardObjects(draft as GameState, step.copyFrom, env);
  return {
    defId,
    type: def.type,
    count,
    exhausted: step.exhausted ?? def.type === "unit",
    model: models.length === 1 ? models[0] : undefined,
  };
}

/** Creates (or queues to be played) `n` tokens at `location`; the ids created straight on the board. */
function place(
  draft: Draft<GameState>,
  step: TokenInstruction & { readonly kind: "playToken" | "createToken" },
  env: StepEnv,
  { defId, type, exhausted, model }: Plan,
  location: Location,
  n: number,
  controller: Seat,
): CardInstanceId[] {
  const created: CardInstanceId[] = [];
  for (let i = 0; i < n; i += 1) {
    if (step.kind === "playToken") {
      const executed = perform(
        draft,
        {
          kind: "playToken",
          token: step.token,
          permanent: type,
          controller,
          location,
          exhausted,
          ...(step.keywords === undefined ? {} : { keywords: step.keywords }),
          ...(model === undefined ? {} : { copyFrom: model }),
        },
        env.ctx,
      );
      for (const result of executed) created.push(...result.cards);
      continue;
    }
    const id = mintInstanceId(draft);
    draft.cards[id] = {
      id,
      defId,
      owner: controller,
      controller,
      token: true,
      exhausted,
      damage: 0,
      damageBy: {},
      lastDamage: null,
      timestamp: draft.nextTimestamp++,
    };
    {
      // 440.2: created straight at its Location, through the same `enterBoard`
      // (replacements apply, 367) with no zone to leave.
      const entered: ExecutedEvent | undefined = perform(
        draft,
        {
          kind: "enterBoard",
          card: id,
          created: true,
          location,
          exhausted,
          controller,
          permanent: type === "unit" ? "unit" : "gear",
        },
        env.ctx,
      ).find(({ event }) => event.kind === "enterBoard" && event.card === id);
      if (entered === undefined) {
        // Replaced by something that stops it: it was never on the board, so it is gone.
        delete draft.cards[id];
        continue;
      }
      const placed = entered.cards[0];
      if (placed === undefined || !draft.cards[placed]) continue;
      copyUnitTraits(draft, placed, model, env.ctx);
      grantTokenKeywords(draft, placed, step.keywords ?? [], env.ctx);
      created.push(placed);
    }
  }
  return created;
}

function done(
  step: TokenInstruction & { readonly kind: string },
  total: number,
  created: readonly CardInstanceId[],
) {
  return { did: step.kind === "createToken" ? created.length > 0 : total > 0, value: [...created] };
}

/** The progress of a `chosen` instruction between its questions (plain data, kept in the decision). */
interface Progress {
  readonly total: number;
  readonly left: number;
  readonly created: readonly string[];
}

/** 355.2 / 184.2: a unit can't be played to a battlefield that forbids it, whoever names it. */
function blocked(
  state: GameState,
  env: StepEnv,
  p: Plan,
  controller: Seat,
  location: Location,
): boolean {
  return (
    p.type === "unit" &&
    location.kind === "battlefield" &&
    playLocationBlocked(state, controller, location.id, env.ctx.defs, env.ctx.rules.effectProviders)
  );
}

/**
 * "Play N unit tokens", no Location printed: one question per token, among the Locations a unit
 * played by the same player could go to. With one, no question; with none, nothing is played.
 */
function chooseNext(
  draft: Draft<GameState>,
  step: PlayTokenStep | CreateTokenStep,
  env: StepEnv,
  p: Plan,
  progress: Progress,
  controller: Seat,
): StepOutcome {
  const created = progress.created as CardInstanceId[];
  if (progress.left <= 0) return done(step, progress.total, created);
  // A token gear asked about ("play a Bomb gear token to a battlefield") keeps offering the
  // controlled battlefields besides the Base, which is all a gear gets by default (148.1.a.1).
  const options: readonly Location[] =
    p.type === "gear"
      ? [
          { kind: "base", seat: controller },
          ...draft.battlefields
            .filter((bf) => bf.controller === controller)
            .map((bf): Location => ({ kind: "battlefield", id: bf.card })),
        ]
      : tokenPlayLocations(
          draft as GameState,
          controller,
          p.defId,
          env.ctx.defs,
          env.ctx.rules.effectProviders,
        );
  const [only] = options;
  if (only === undefined) return { did: created.length > 0, value: [...created] };
  if (options.length === 1) {
    const rest = place(draft, step, env, p, only, progress.left, controller);
    return done(step, progress.total, [...created, ...rest]);
  }
  return {
    ask: {
      kind: "chooseLocation",
      options: options.map((location) => (location.kind === "base" ? "base" : location.id)),
      play: true,
      token: p.defId,
    },
    seat: controller,
    memo: progress as unknown as DecisionValue,
  };
}

const tokens: StepHandler<PlayTokenStep | CreateTokenStep> = {
  run(draft, step, env) {
    const state = draft as GameState;
    // "Its controller plays…" sem objeto: o que ia ser lido nunca saiu (kill
    // trocado por replacement, por exemplo), então não há controlador a ler (#654).
    if (actorReadsEmptyBind(step, env)) return { did: false };
    const controller = tokenController(state, step, env);
    const p = plan(draft, step, env);
    // 811.1.d.5: from face down, the unit tokens you play go to that battlefield.
    const { hiddenAt } = env.frame;
    if (
      hiddenAt !== undefined &&
      step.kind === "playToken" &&
      p.type === "unit" &&
      controller === env.frame.controller
    ) {
      const there: Location = { kind: "battlefield", id: hiddenAt };
      // 811.1.d.5: it must be played there; where it can't, it isn't played at all.
      if (blocked(state, env, p, controller, there)) return { did: false, value: [] };
      const created = place(draft, step, env, p, there, p.count, controller);
      return { did: created.length > 0, value: created };
    }
    if (step.location === "chosen") {
      return chooseNext(
        draft,
        step,
        env,
        p,
        { total: p.count, left: p.count, created: [] },
        controller,
      );
    }
    if (step.location === "chosenBattlefield") {
      const options = draft.battlefields.map((bf) => bf.card);
      if (options.length === 0 || p.count === 0) {
        return step.kind === "createToken" ? done(step, p.count, []) : { did: false, value: [] };
      }
      return {
        ask: { kind: "chooseObjects", options, min: 1, max: 1 },
        memo: null,
      };
    }
    const location = destination(state, step, env, controller);
    if (location === null) return { did: false };
    const index =
      location.kind === "battlefield"
        ? state.battlefields.findIndex((bf) => bf.card === location.id)
        : -1;
    if (location.kind === "base" ? location.seat !== controller : index < 0) {
      return { did: false };
    }
    if (step.kind === "playToken" && blocked(state, env, p, controller, location)) {
      return { did: false, value: [] };
    }
    const created = place(draft, step, env, p, location, p.count, controller);
    return step.kind === "createToken"
      ? done(step, p.count, created)
      : { did: created.length > 0, value: created };
  },
  resume(draft, step, answer, env, memo) {
    const controller = tokenController(draft as GameState, step, env);
    if (step.location === "chosenBattlefield") {
      const chosen = Array.isArray(answer) ? answer[0] : undefined;
      if (typeof chosen !== "string") return { did: false, value: [] };
      const location: Location = { kind: "battlefield", id: chosen as CardInstanceId };
      if (!draft.battlefields.some((bf) => bf.card === location.id)) {
        return { did: false, value: [] };
      }
      const p = plan(draft, step, env);
      const created = place(draft, step, env, p, location, p.count, controller);
      return step.kind === "createToken"
        ? done(step, p.count, created)
        : { did: created.length > 0, value: created };
    }
    const progress = memo as unknown as Progress;
    if (typeof answer !== "string") {
      throw new InternalEngineError("chooseLocation answers a location token");
    }
    const location: Location =
      answer === "base"
        ? { kind: "base", seat: controller }
        : { kind: "battlefield", id: answer as CardInstanceId };
    const p = plan(draft, step, env);
    const placed = place(draft, step, env, p, location, 1, controller);
    return chooseNext(
      draft,
      step,
      env,
      p,
      {
        ...progress,
        left: progress.left - 1,
        created: [...progress.created, ...placed],
      },
      controller,
    );
  },
};

const copyTraits: StepHandler<CopyTraitsStep> = {
  run(draft, step, env) {
    const state = draft as GameState;
    const models = boardObjects(state, step.from, env);
    const model = models.length === 1 ? models[0] : undefined;
    if (model === undefined) return { did: false, value: [] };
    const copied: CardInstanceId[] = [];
    const sourceId = env.frame.source ?? undefined;
    for (const target of boardObjects(state, step.target, env)) {
      if (target === model) continue;
      const options = {
        ...(step.duration === undefined ? {} : { duration: step.duration }),
        ...(sourceId === undefined ? {} : { sourceId }),
      };
      if (copyUnitTraits(draft, target, model, env.ctx, options)) copied.push(target);
    }
    return { did: copied.length > 0, value: copied };
  },
};

export const TOKEN_STEP_HANDLERS = {
  playToken: tokens as StepHandler,
  createToken: tokens as StepHandler,
  copyTraits: copyTraits as StepHandler,
};
