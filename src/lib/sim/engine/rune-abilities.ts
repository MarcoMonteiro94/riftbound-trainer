/**
 * Add abilities activated outside the chain (430): a rune's (164.2) through
 * the `activateRune` intent, and any Add ability with the right timing while
 * a cost is being paid (`payWith`, 357.1.a, 204.4.b.1, 430.3).
 *
 * The abilities are the source's script (`CardDefinition.abilities`): a basic
 * rune has `exhaust` ([Reaction][>] [E]: Add [1]) and `recycle`
 * ([Reaction][>] Recycle this: Add [C]); nothing about runes is fixed here,
 * so a rune with other abilities only needs its script.
 *
 * An Add ability resolves at once, even during a task or a resolution
 * (430.2): it never goes on the chain and Priority does not change. Its cost
 * is paid ([E], "Recycle this", the Rune Pool, then what the cost payer
 * handles) and its effect runs right after.
 *
 * An Add ability marked `anyPlayer` (378.2) may be activated by any player
 * while its source is on the board, through `activateRune` or `payWith`.
 */

import type { Draft } from "immer";
import type { EngineRules } from "./chain";
import {
  activatorOf,
  assertLimit,
  exhaustSource,
  findAbility,
  isAddAbility,
  mayActivate,
  otherCost,
  payOthers,
  poolCost,
  recycleSource,
  type Activation,
} from "./dsl/activated";
import { evaluateCondition } from "./dsl/evaluate";
import { runSteps, type ExecutorFrame } from "./dsl/interpreter";
import { markAbilityUsed } from "./dsl/passives";
import { addsUnresolvedC } from "./dsl/steps/resources";
import { watchesExhausted } from "./dsl/triggers";
import { isIllegalIntentError, type Reject } from "./errors";
import type { PayWithEntry } from "./intents";
import { timingOf } from "./keywords";
import { timingAllows, type PlayTiming } from "./play";
import { payCost, spendContext } from "./runes";
import {
  cardInstanceId,
  DOMAINS,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameEvent,
  type GameState,
  type RuneAbility,
  type RunePool,
  type Seat,
} from "./types";
import { locateCard } from "./zones";

/** What activating an Add ability needs from the reducer. */
export interface AddContext {
  readonly defs: CardDefinitionMap;
  readonly rules: EngineRules;
  readonly reject: Reject;
}

const RUNE_ABILITIES: readonly string[] = ["exhaust", "recycle"] satisfies RuneAbility[];

/**
 * What the pool gained, in the `runeActivated` shape when it is one kind:
 * Energy only, or Power of one domain only. Null otherwise.
 */
function runeAdded(
  before: RunePool,
  after: RunePool,
): { energy: number } | { power: (typeof DOMAINS)[number]; amount: number } | null {
  const energy = after.energy - before.energy;
  const universal = after.universal - before.universal;
  const powers = DOMAINS.map((domain) => ({
    domain,
    amount: after.power[domain] - before.power[domain],
  })).filter(({ amount }) => amount !== 0);
  if (universal !== 0) return null;
  if (powers.length === 0) return energy > 0 ? { energy } : null;
  if (energy !== 0 || powers.length > 1) return null;
  return { power: powers[0]!.domain, amount: powers[0]!.amount };
}

/**
 * Activate the Add ability `abilityId` of `sourceId` for `seat`, with the
 * timing `timing` (the state the activation is read against: now, or before
 * the card being paid for went on the chain). Checks the source and its
 * ability (380), its controller (378), its timing (381: [Reaction] at any
 * time, otherwise the ability's own timing), its condition and limit; pays
 * the cost and runs the effect at once (430.2). Priority is the caller's
 * check: `activateRune` needs it, paying a cost does not (430.3).
 *
 * The event is `runeActivated` for a rune's `exhaust` or `recycle` that added
 * one kind of resource (the basic runes, 164.2), `abilityActivated` (with no
 * chain item) otherwise.
 */
export function activateAddAbility(
  draft: Draft<GameState>,
  seat: Seat,
  sourceId: CardInstanceId,
  abilityId: string,
  timing: PlayTiming,
  { defs, rules, reject }: AddContext,
): GameEvent[] {
  const act = findAbility(draft, sourceId, abilityId, defs, reject, rules.effectProviders);
  const { ability, def, source } = act;
  if (!isAddAbility(ability)) {
    return reject("invalid_intent", `${def.name}'s ability ${abilityId} is not an Add ability`);
  }
  if (addsUnresolvedC(ability.effect, def.domains)) {
    return reject("invalid_target", `${def.name} has several domains: its Add [C] is not modelled`);
  }
  if (!mayActivate(draft as GameState, act, seat)) {
    const activator = activatorOf(draft as GameState, act);
    return reject("not_controller", `${def.name} is controlled by ${activator ?? "nobody"} (378)`);
  }
  const keyword = timingOf(draft as GameState, defs, ability);
  if (!timingAllows(keyword, timing)) {
    return reject(
      "invalid_timing",
      `${def.name}'s ability (${keyword === "normal" ? "no timing keyword" : keyword}) cannot ` +
        `be activated now: ${timing.ownTurn ? "own" : "opponent's"} turn (381, 430.3)`,
    );
  }
  if (
    ability.condition &&
    !evaluateCondition(draft as GameState, ability.condition, {
      defs,
      rules,
      source: source.id,
      controller: seat,
      bindings: {},
    })
  ) {
    return reject("condition_not_met", `${def.name}'s ability cannot be used now (377.2.b)`);
  }
  assertLimit(draft as GameState, seat, act, reject);

  const pool = draft.runePools[seat];
  const before: RunePool = {
    energy: pool.energy,
    power: { ...pool.power },
    universal: pool.universal,
  };
  const events: GameEvent[] = [];
  const frame: Draft<ExecutorFrame> = {
    source: source.id,
    sourceType: "ability",
    controller: seat,
    bindings: {},
    targets: {},
    modes: [],
  };
  payAddCost(draft, seat, act, frame, { defs, rules, reject }, events);
  if (ability.limit !== undefined) markAbilityUsed(draft, source.id, ability.id);

  const effectEvents: GameEvent[] = [];
  const { suspended } = runSteps(draft, frame as ExecutorFrame, [ability.effect], {
    defs,
    rules,
    events: effectEvents,
  });
  if (suspended) {
    // The decision would wait in the middle of an intent that does not wait.
    return reject(
      "invalid_intent",
      `${def.name}'s Add ability asks a decision: activate it with activateAbility`,
    );
  }

  const added = runeAdded(before, draft.runePools[seat] as RunePool);
  const event: GameEvent =
    def.type === "rune" && RUNE_ABILITIES.includes(ability.id) && added !== null
      ? { kind: "runeActivated", seat, rune: source.id, ability: ability.id as RuneAbility, added }
      : {
          kind: "abilityActivated",
          seat,
          source: source.id,
          defId: def.id,
          abilityId: ability.id,
          energyCost: poolCost(ability.cost).energy,
          item: null,
        };
  return [event, ...events, ...effectEvents];
}

/**
 * 405: pay an Add ability's Base Cost (its first; an Add with several is
 * activated with `activateAbility`). The effect then reads the source where
 * "Recycle this" moved it, and a `payAny` amount from `frame`.
 */
function payAddCost(
  draft: Draft<GameState>,
  seat: Seat,
  act: Activation,
  frame: Draft<ExecutorFrame>,
  { defs, rules, reject }: AddContext,
  events: GameEvent[],
): void {
  const { cost } = act.ability;
  if (cost.exhaustSelf) exhaustSource(draft, act, reject, events, watchesExhausted(defs));
  if (cost.recycleSelf) frame.source = recycleSource(draft, act, defs, events);
  const fromPool = poolCost(cost);
  if (fromPool.energy > 0 || fromPool.power.length > 0) {
    const left = payCost(draft.runePools[seat] as RunePool, fromPool, act.def.domains, {
      context: spendContext(draft as GameState, {
        kind: "activatedAbility",
        sourceType: act.def.type,
      }),
    });
    if (isIllegalIntentError(left)) return reject(left.code, left.message);
    draft.runePools[seat] = left;
  }
  const others = otherCost(cost);
  if (Object.keys(others).length > 0) {
    payOthers(draft, others, frame, { defs, rules, events }, reject);
  }
}

/**
 * 164.2: activate the `exhaust` or `recycle` ability of the rune `runeId`.
 * The rune must be a rune in its controller's Base (161, 191.4); then it is
 * any Add ability.
 */
export function activateRuneAbility(
  draft: Draft<GameState>,
  seat: Seat,
  runeId: string,
  ability: RuneAbility,
  timing: PlayTiming,
  ctx: AddContext,
): GameEvent[] {
  const id = cardInstanceId(runeId);
  const rune = Object.hasOwn(draft.cards, id) ? draft.cards[id] : undefined;
  if (!rune) return ctx.reject("card_not_found", `No card ${runeId}`);
  if (ctx.defs[rune.defId]?.type !== "rune") {
    return ctx.reject("invalid_target", `${runeId} is not a rune`);
  }
  if (locateCard(draft as GameState, id)?.zone !== "base") {
    return ctx.reject("invalid_target", `Rune ${runeId} is not on the board`);
  }
  return activateAddAbility(draft, seat, id, ability, timing, ctx);
}

/**
 * 357.1.a, 204.4.b.1, 430.3: the Add abilities listed in `payWith`, in order,
 * while a cost is being paid, without Priority. A rune is named by its
 * ability (`{ runeId, ability }`), any other source by `{ sourceId,
 * abilityId }`. `timing` is the state before the card or ability being paid
 * for went on the chain: an Add without [Reaction] is usable only when its
 * own timing allows it then (not on the opponent's turn).
 */
export function activatePayWith(
  draft: Draft<GameState>,
  seat: Seat,
  payWith: readonly PayWithEntry[],
  timing: PlayTiming,
  ctx: AddContext,
): GameEvent[] {
  return payWith.flatMap((entry) =>
    "runeId" in entry
      ? activateRuneAbility(draft, seat, entry.runeId, entry.ability, timing, ctx)
      : activateAddAbility(draft, seat, entry.sourceId, entry.abilityId, timing, ctx),
  );
}
