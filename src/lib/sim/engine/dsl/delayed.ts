/**
 * Delayed Abilities (390–393) and Linked Abilities (394–398).
 *
 * - **Creating** (`createDelayed`): the step records a `DelayedInstance` in
 *   `GameState.delayed`, with its source, controller, window and what the
 *   creating effect had bound or targeted, read now (359.3.f.3.a). A window
 *   that already ended is not created (359.3.e.16): "this turn" once this
 *   turn's Ending Special Cleanup ran (the Expiration Step).
 * - **Delayed Triggers** (391.2): `collectTriggers` (`triggers.ts`) matches
 *   the events against them like against printed triggered abilities, with
 *   the captured bindings. They work even if their source left the board
 *   (393). One that triggers goes on the chain as a Pending item carrying
 *   its own steps (like a Reflexive Trigger's, `reflexive.ts`); a `once` one
 *   ends as it triggers.
 * - **Delayed Passives** (391.4): `delayedEffects` (`passives.ts`), one of the
 *   `EFFECT_PROVIDERS`, derives their effects while the window is open, so
 *   `activeEffects` (Might, keywords, costs) sees them.
 * - **Delayed Replacements** (391.3): registered as script interceptors when created.
 * - **Expiration**: in step 3d of the Ending Special Cleanup (317.2.c) of the
 *   turn their window ends in (`expireDelayed`, `cleanup.ts`).
 * - **Linked** (394–398): `linkObjects` records objects an ability affected
 *   under the source and a `linkId`; `readLinked`, in another ability of the
 *   same set (the same source, 396), binds those still in the game. A card
 *   that changed zones is a new object (124), so only the objects the set
 *   affected are found (398), never another card with the same name.
 *
 * Known limit: one created while an item resolves does not see the events
 * of that same resolution that came after it (`fresh`): it starts with the
 * next step. Never a false trigger, at worst a missed one.
 *
 * A `once` Delayed Passive ("the next spell you play this turn") ends when
 * its controller plays the first card that matches its `window.filter` (any
 * card without one). Its modifier applies to that play; a `bonusDamage` op it
 * had is carried, scoped to that card, until the card resolves (`consumeOncePassives`).
 *
 * A Delayed Trigger's cost and limit, and a Delayed Linked Ability's implicit
 * window (391.5), remain open. Windows are spans of turns.
 */

import type { Draft } from "immer";
import { InternalEngineError } from "../errors";
import { addEffect, thisTurnEnded, turnWindowEnd } from "../layers";
import {
  opponentOf,
  type CardDefinitionMap,
  type CardInstanceId,
  type DelayedInstance,
  type GameEvent,
  type GameState,
  type Seat,
} from "../types";
import type { ReplacementEffect, ScriptReplacementEvent } from "../replacement";
import { evaluateCondition, matchesFilter, objectsMatching, resolveEffectOp } from "./evaluate";
import type { EngineRules } from "../chain";
import type { ObjectFilter } from "./filter";
import type { DelayedAbility, TriggeredAbility } from "./ability";
import type { BoundRef } from "./amount";
import type { Ability } from "./ability";
import type { BoundValue, EvalContext } from "./evaluate";
import type { StepHandler } from "./interpreter";
import type { CreateDelayedStep } from "./step";

/* ---------------------------------------------------------------- */
/*  Linked abilities (394–398): the steps                          */
/* ---------------------------------------------------------------- */

/**
 * "Banish a unit (with this)": record the objects `target` names under the
 * source and `linkId`, for the other abilities of the set (395.1).
 */
export interface LinkObjectsStep {
  readonly kind: "linkObjects";
  readonly linkId: string;
  readonly target: BoundRef;
}

/**
 * "The units banished with this": bind, as `bind`, the objects recorded under
 * the source and `linkId` that are still in the game (398).
 */
export interface ReadLinkedStep {
  readonly kind: "readLinked";
  readonly linkId: string;
  readonly bind: string;
}

/** 444: replace the next matching event in the window with nothing. */
export interface SkipStep {
  readonly kind: "skip";
  readonly event: ScriptReplacementEvent;
  readonly filter: ObjectFilter;
  readonly window: DelayedAbility["window"];
}

declare module "./step" {
  interface StepKinds {
    skip: SkipStep;
    linkObjects: LinkObjectsStep;
    readLinked: ReadLinkedStep;
  }
}

/** The key of a set of linked objects in `GameState.linked`. */
export function linkKey(source: CardInstanceId, linkId: string): string {
  return `${source}:${linkId}`;
}

/** The objects the set `linkId` of `source` affected that are still in the game (124, 398). */
export function linkedObjects(
  state: GameState,
  source: CardInstanceId,
  linkId: string,
): CardInstanceId[] {
  const key = linkKey(source, linkId);
  const ids = Object.hasOwn(state.linked, key) ? state.linked[key]! : [];
  return ids.filter((id) => Object.hasOwn(state.cards, id));
}

function boundIds(env: Parameters<StepHandler["run"]>[2], ref: BoundRef): CardInstanceId[] {
  const value = env.evalCtx.bindings[ref.bound];
  if (value === undefined) throw new InternalEngineError(`${ref.bound} is not bound`);
  if (typeof value === "number" || typeof value === "string") {
    throw new InternalEngineError(`${ref.bound} is not a set of objects`);
  }
  return [...value];
}

/** The object whose linked set is read: the granting object for attached Effect Text (395). */
function linkedSource(env: Parameters<StepHandler["run"]>[2]): CardInstanceId | null {
  return env.frame.linkSource ?? env.frame.source;
}

const linkObjects: StepHandler<LinkObjectsStep> = {
  run: (draft, step, env) => {
    const source = linkedSource(env);
    if (source === null) throw new InternalEngineError("linkObjects needs a source");
    const ids = boundIds(env, step.target).filter((id) => Object.hasOwn(draft.cards, id));
    if (ids.length === 0) return { did: false, value: [] };
    const key = linkKey(source, step.linkId);
    const known = Object.hasOwn(draft.linked, key) ? [...draft.linked[key]!] : [];
    draft.linked[key] = [...known, ...ids.filter((id) => !known.includes(id))];
    return { did: true, value: ids };
  },
};

const readLinked: StepHandler<ReadLinkedStep> = {
  run: (draft, step, env) => {
    const source = linkedSource(env);
    if (source === null) throw new InternalEngineError("readLinked needs a source");
    const ids = linkedObjects(draft as GameState, source, step.linkId);
    return { did: ids.length > 0, value: ids };
  },
};

/* ---------------------------------------------------------------- */
/*  Creating (390–393, 359.3.e.16, 359.3.f.3.a)                     */
/* ---------------------------------------------------------------- */

/**
 * The definition of the effect's source: of the card while it exists, else of
 * the item resolving now (a trigger whose source left the board, 393).
 */
function sourceDefId(state: GameState, sourceId: CardInstanceId): string | null {
  if (Object.hasOwn(state.cards, sourceId)) return state.cards[sourceId]!.defId;
  const item = state.chain.items.find((candidate) => candidate.id === state.chain.resolvingItem);
  const defId = (item?.payload as { defId?: unknown } | undefined)?.defId;
  return typeof defId === "string" ? defId : null;
}

const createDelayed: StepHandler<CreateDelayedStep> = {
  run: (draft, step, env) => {
    const { window, ability } = step.delayed;
    if (
      ability.kind !== "triggered" &&
      ability.kind !== "passive" &&
      ability.kind !== "replacement"
    ) {
      throw new InternalEngineError(`A Delayed ${ability.kind} ability is not modelled`);
    }
    if (ability.kind === "triggered" && (ability.cost !== undefined || ability.limit)) {
      throw new InternalEngineError("A Delayed Trigger with a cost or a limit is not modelled");
    }
    const state = draft as GameState;
    // 359.3.e.16: a window that ended before it was generated.
    if (window.duration === "thisTurn" && thisTurnEnded(state)) return { did: false };
    const sourceId = env.frame.source;
    if (sourceId === null) throw new InternalEngineError("createDelayed needs a source");
    const controller = env.frame.controller;
    const endsAfterTurn = turnWindowEnd(state, window.duration, controller);
    const bindings: Record<string, BoundValue> = {};
    for (const [name, value] of Object.entries(env.evalCtx.bindings)) {
      bindings[name] = typeof value === "number" || typeof value === "string" ? value : [...value];
    }
    // 359.3: a Delayed Passive created by a spell fixes its dynamic Might values now.
    const storedAbility: Ability =
      ability.kind === "passive"
        ? {
            ...ability,
            effects: ability.effects.map((spec) => ({
              ...spec,
              op: resolveEffectOp(state, spec.op, env.evalCtx),
            })),
          }
        : ability;
    const instance: DelayedInstance = {
      id: `dl${state.nextInstance}`,
      timestamp: state.nextTimestamp,
      sourceId,
      defId: sourceDefId(state, sourceId),
      controller,
      bindings,
      duration: window.duration,
      ...(endsAfterTurn === undefined ? {} : { endsAfterTurn }),
      ...(window.once ? { once: true as const } : {}),
      ...(window.filter === undefined ? {} : { onceFilter: window.filter }),
      fresh: true,
      ability: storedAbility,
    };
    draft.nextInstance += 1;
    draft.nextTimestamp += 1;
    if (ability.kind === "replacement") {
      const effect: ReplacementEffect = {
        id: instance.id,
        kind: "script",
        timestamp: instance.timestamp,
        sourceId,
        controller,
        script: {
          ability,
          bindings,
          duration: window.duration,
          ...(endsAfterTurn === undefined ? {} : { endsAfterTurn }),
          ...(window.once ? { once: true } : {}),
        },
        ...(ability.limit ? { uses: { perTurn: ability.limit.times, usedThisTurn: 0 } } : {}),
      };
      draft.replacements.push(JSON.parse(JSON.stringify(effect)));
    } else {
      draft.delayed.push(JSON.parse(JSON.stringify(instance)));
    }
    return { did: true };
  },
};

const skip: StepHandler<SkipStep> = {
  run: (draft, step, env) =>
    createDelayed.run(
      draft,
      {
        kind: "createDelayed",
        delayed: {
          window: { ...step.window, once: true },
          ability: {
            id: "skip",
            kind: "replacement",
            event: step.event,
            filter: step.filter,
            mode: "instead",
            replaceWith: "skip",
          },
        },
      },
      env,
    ),
};

/** The step handlers of Delayed and Linked Abilities. */
export const DELAYED_STEP_HANDLERS: Readonly<Record<string, StepHandler>> = Object.freeze({
  skip: skip as StepHandler,
  createDelayed: createDelayed as StepHandler,
  linkObjects: linkObjects as StepHandler,
  readLinked: readLinked as StepHandler,
});

/* ---------------------------------------------------------------- */
/*  Once Delayed Passives (391.4)                                   */
/* ---------------------------------------------------------------- */

/**
 * 391.4: a `once` Delayed Passive ends when its controller plays the first
 * card matching `window.filter` (any card without one). The play that spends
 * it still gets its modifier (the cost was already priced when `cardPlayed`
 * was emitted); a `bonusDamage` op is moved to a stored effect scoped to that
 * card so it still applies while that card resolves, and not to later ones.
 */
export function consumeOncePassives(
  draft: Draft<GameState>,
  events: readonly GameEvent[],
  defs: CardDefinitionMap,
  rules: Pick<EngineRules, "effectProviders">,
): void {
  for (const event of events) {
    if (event.kind !== "cardPlayed") continue;
    const state = draft as GameState;
    const consumed: string[] = [];
    for (const instance of draft.delayed) {
      const { ability } = instance;
      if (ability.kind !== "passive" || instance.once !== true) continue;
      if (instance.controller !== event.seat) continue;
      const ctx = delayedEvalContext(instance, defs, rules);
      if (
        instance.onceFilter !== undefined &&
        !matchesFilter(state, event.card, instance.onceFilter, ctx, { anyZone: true })
      ) {
        continue;
      }
      if (ability.condition && !evaluateCondition(state, ability.condition, ctx)) continue;
      consumed.push(instance.id);
      for (const spec of ability.effects) {
        if (spec.op.kind !== "bonusDamage") continue;
        const targets: (CardInstanceId | Seat)[] =
          typeof spec.affects === "object" && "player" in spec.affects
            ? [
                spec.affects.player === "you"
                  ? instance.controller
                  : opponentOf(instance.controller),
              ]
            : spec.affects === "self" || "bound" in spec.affects
              ? []
              : objectsMatching(state, spec.affects, ctx).sort();
        for (const target of targets) {
          addEffect(
            draft,
            defs,
            {
              sourceId: instance.sourceId,
              target,
              op: spec.op,
              duration: "thisTurn",
              controller: instance.controller,
              onlyFor: event.card,
            },
            rules.effectProviders,
          );
        }
      }
    }
    if (consumed.length > 0) {
      draft.delayed = draft.delayed.filter((instance) => !consumed.includes(instance.id));
    }
  }
}

/* ---------------------------------------------------------------- */
/*  Expiration (317.2.c)                                            */
/* ---------------------------------------------------------------- */

/**
 * 317.2.c, step 3d: the Delayed Abilities whose window ends with this turn
 * go. Returns whether any went.
 */
export function expireDelayed(draft: Draft<GameState>): boolean {
  const turn = draft.turn.number;
  const kept = draft.delayed.filter(
    (instance) => instance.endsAfterTurn === undefined || instance.endsAfterTurn > turn,
  );
  const keptReplacements = draft.replacements.filter((effect) => {
    const ends = effect.script?.endsAfterTurn ?? effect.prevent?.endsAfterTurn;
    return ends === undefined || ends > turn;
  });
  const changed =
    kept.length !== draft.delayed.length || keptReplacements.length !== draft.replacements.length;
  if (kept.length !== draft.delayed.length) draft.delayed = kept;
  if (keptReplacements.length !== draft.replacements.length) draft.replacements = keptReplacements;
  return changed;
}

/** The Delayed Abilities created during the events just matched now see the next ones. */
export function settleFreshDelayed(draft: Draft<GameState>): void {
  for (const instance of draft.delayed) {
    if (instance.fresh) delete (instance as { fresh?: true }).fresh;
  }
}

/** Remove a `once` Delayed Ability that was just applied (it triggered). */
export function removeDelayed(draft: Draft<GameState>, id: string): void {
  draft.delayed = draft.delayed.filter((instance) => instance.id !== id);
}

/**
 * The Delayed Triggers whose window is open, oldest first; `fresh` ones too
 * unless `settledOnly`.
 */
export function delayedTriggers(
  state: GameState,
  settledOnly = false,
): (DelayedInstance & { readonly ability: TriggeredAbility })[] {
  return state.delayed.filter(
    (instance): instance is DelayedInstance & { readonly ability: TriggeredAbility } =>
      instance.ability.kind === "triggered" && !(settledOnly && instance.fresh === true),
  );
}

/** The context a Delayed Ability's filters and conditions are read with. */
export function delayedEvalContext(
  instance: DelayedInstance,
  defs: CardDefinitionMap,
  rules: EvalContext["rules"],
): EvalContext {
  return {
    defs,
    rules,
    source: instance.sourceId,
    controller: instance.controller,
    bindings: instance.bindings,
  };
}
