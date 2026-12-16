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
import { InternalEngineError } from "../../errors";
import type { CardInstanceId, ChainItem, ChainItemId, DecisionValue, GameState } from "../../types";
import { hasRestriction } from "../../restrictions";
import { moveCard } from "../../zones";
import type { BoundRef } from "../amount";
import type { StepEnv, StepHandler, StepOutcome } from "../interpreter";
import { markModeChosen, modeRequest, modeStepOf } from "../modes";
import {
  effectOfItem,
  recordNewTargets,
  remadeSpecs,
  splitBonusOf,
  remakeOptions,
  targetedEvent,
  targetRequest,
} from "../targets";

/** 426.3: "Counter [a spell or ability on the chain]", chosen as a target. */
export interface CounterStep {
  readonly kind: "counter";
  readonly target: BoundRef;
  readonly bind?: string;
}

/** 751: "Choose new targets for [a spell or ability on the chain]", by its controller. */
export interface NewChoicesStep {
  readonly kind: "newChoices";
  readonly target: BoundRef;
  readonly bind?: string;
}

/**
 * 820.2: the additional execution of a [Repeat] starts by making the spell's
 * choices again. The engine puts it between two executions of the spell's
 * effect (`runSpellScript`); no script writes it.
 */
export interface RemakeChoicesStep {
  readonly kind: "remakeChoices";
}

declare module "../step" {
  interface StepKinds {
    counter: CounterStep;
    newChoices: NewChoicesStep;
    remakeChoices: RemakeChoicesStep;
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
    const countered: ChainItem[] = [];
    for (const item of items) {
      if (item.kind === "card") {
        if (
          hasRestriction(
            draft as GameState,
            env.ctx.defs,
            item.sourceId!,
            "counter",
            env.ctx.rules.effectProviders,
          )
        ) {
          continue;
        }
        const card = draft.cards[item.sourceId!]!;
        // 829.1.b.1: a Flow spell that leaves the chain is banished, not trashed.
        const to = chainExitZone(item, card.owner);
        moveCard(draft, item.sourceId!, to, {
          events: env.ctx.events,
          ...(to.zone === "banishment"
            ? {
                onArrival: (banishedId) =>
                  env.ctx.events.push({
                    kind: "banished",
                    card: item.sourceId!,
                    owner: card.owner,
                    banishedId,
                    by: item.controller,
                  }),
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
      countered.push(item);
    }
    return { did: countered.length > 0, value: countered.map(objectIdOf) };
  },
};

/** What `newChoices` keeps between the questions it asks. */
interface NewChoicesMemo {
  readonly item: ChainItemId;
  readonly index: number;
  readonly chosen: Readonly<Record<string, CardInstanceId[]>>;
}

function itemById(draft: Draft<GameState>, id: ChainItemId): Draft<ChainItem> | undefined {
  return draft.chain.items.find((item) => item.id === id && item.status === "finalized");
}

/**
 * Ask the choice `index` of `item`'s targets, or record them all once every
 * one is remade. The first choice that cannot be made negates the
 * instruction (753.2): nothing changes.
 */
function remakeFrom(
  draft: Draft<GameState>,
  item: ChainItem,
  index: number,
  chosen: Record<string, CardInstanceId[]>,
  env: StepEnv,
): StepOutcome {
  const state = draft as GameState;
  const specs = remadeSpecs(state, item, env.ctx.defs);
  for (let at = index; at < specs.length; at += 1) {
    const spec = specs[at]!;
    const options = remakeOptions(state, item, specs, at, chosen, env.ctx);
    if (options === null) return { did: false, value: [] };
    const request = targetRequest(
      spec,
      options,
      splitBonusOf(state, spec, item.controller, env.ctx.defs, env.ctx.rules),
      state,
      env.evalCtx,
    );
    if (request.max > 0) {
      const memo: NewChoicesMemo = { item: item.id, index: at, chosen };
      return {
        ask: request,
        seat: item.controller,
        memo: memo as unknown as DecisionValue,
      };
    }
    chosen[spec.bind] = [];
  }
  const target = itemById(draft, item.id);
  if (!target) throw new InternalEngineError(`newChoices: item ${item.id} left the chain`);
  recordNewTargets(target, specs, chosen, env.ctx.events, draft as GameState);
  return { did: true, value: [objectIdOf(item)] };
}

const newChoicesHandler: StepHandler<NewChoicesStep> = {
  run(draft, step, env): StepOutcome {
    const [item] = itemsOf(draft as GameState, step.target, env);
    // 753.2: nothing to remake (no item, or one that chose nothing) is negated.
    if (item === undefined) return { did: false, value: [] };
    if (remadeSpecs(draft as GameState, item, env.ctx.defs).length === 0) {
      return { did: false, value: [] };
    }
    return remakeFrom(draft, item, 0, {}, env);
  },
  resume(draft, _step, answer, env, memo): StepOutcome {
    const saved = memo as unknown as NewChoicesMemo;
    const item = itemById(draft, saved.item);
    if (!item) throw new InternalEngineError(`newChoices: item ${saved.item} left the chain`);
    const specs = remadeSpecs(draft as GameState, item as ChainItem, env.ctx.defs);
    const chosen = { ...saved.chosen, [specs[saved.index]!.bind]: answer as CardInstanceId[] };
    return remakeFrom(draft, item as ChainItem, saved.index + 1, chosen, env);
  },
};

/** What `remakeChoices` keeps between the questions it asks. */
interface RemakeMemo {
  readonly modes: readonly number[];
  readonly index: number;
  readonly chosen: Readonly<Record<string, CardInstanceId[]>>;
}

/** The item resolving now: the spell whose [Repeat] runs again. */
function resolvingItem(state: GameState): ChainItem | undefined {
  return state.chain.items.find((candidate) => candidate.id === state.chain.resolvingItem);
}

/**
 * Ask the choice `index` of the resolving item's targets, or give them all
 * once every one is made again (820.2, 753.1). A choice that cannot be made
 * leaves the execution without targets: its instructions act on nothing
 * (359.3.e.6).
 */
function remakeOwn(
  state: GameState,
  item: ChainItem,
  index: number,
  chosen: Record<string, CardInstanceId[]>,
  env: StepEnv,
): StepOutcome {
  const specs = remadeSpecs(state, item, env.ctx.defs);
  for (let at = index; at < specs.length; at += 1) {
    const spec = specs[at]!;
    const options = remakeOptions(state, item, specs, at, chosen, env.ctx);
    if (options === null) {
      chosen[spec.bind] = [];
      continue;
    }
    const request = targetRequest(
      spec,
      options,
      splitBonusOf(state, spec, item.controller, env.ctx.defs, env.ctx.rules),
      state,
      env.evalCtx,
    );
    if (request.max > 0) {
      const memo: RemakeMemo = { index: at, chosen, modes: item.frame?.modes ?? [] };
      return { ask: request, seat: item.controller, memo: memo as unknown as DecisionValue };
    }
    chosen[spec.bind] = [];
  }
  for (const spec of specs) {
    const targets = chosen[spec.bind] ?? [];
    chosen[spec.bind] = targets;
    if (targets.length > 0) {
      env.ctx.events.push(targetedEvent(item, targets, state));
    }
  }
  return { did: false, value: [], retarget: chosen, remodes: item.frame?.modes ?? [] };
}

const remakeChoicesHandler: StepHandler<RemakeChoicesStep> = {
  run(draft, _step, env): StepOutcome {
    const state = draft as GameState;
    const item = resolvingItem(state);
    if (item === undefined) throw new InternalEngineError("remakeChoices: nothing is resolving");
    const mode = modeStepOf(effectOfItem(state, item, env.ctx.defs));
    if (mode) return { ask: modeRequest(mode, item, state), seat: item.controller, memo: "modes" };
    return remakeOwn(state, { ...item, frame: env.frame }, 0, {}, env);
  },
  resume(draft, _step, answer, env, memo): StepOutcome {
    const state = draft as GameState;
    const item = resolvingItem(state);
    if (item === undefined) throw new InternalEngineError("remakeChoices: nothing is resolving");
    if (memo === "modes") {
      const modes = (answer as string[]).map(Number).sort((a, b) => a - b);
      const step = modeStepOf(effectOfItem(state, item, env.ctx.defs));
      if (step?.excludeChosenThisTurn === true && item.sourceId !== undefined) {
        for (const mode of modes) markModeChosen(draft, item.sourceId, item.abilityId, mode);
      }
      return remakeOwn(state, { ...item, frame: { ...env.frame, modes } }, 0, {}, env);
    }
    const saved = memo as unknown as RemakeMemo;
    const remade = { ...item, frame: { ...env.frame, modes: saved.modes } };
    const specs = remadeSpecs(state, remade, env.ctx.defs);
    const chosen = { ...saved.chosen, [specs[saved.index]!.bind]: answer as CardInstanceId[] };
    return remakeOwn(state, remade, saved.index + 1, chosen, env);
  },
};

export const CHAIN_STEP_HANDLERS: Readonly<Record<string, StepHandler>> = Object.freeze({
  counter: counterHandler as StepHandler,
  newChoices: newChoicesHandler as StepHandler,
  remakeChoices: remakeChoicesHandler as StepHandler,
});
