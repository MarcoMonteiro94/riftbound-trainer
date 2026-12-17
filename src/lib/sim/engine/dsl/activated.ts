/**
 * Activated abilities (376–381): "cost: effect". The `activateAbility`
 * reducer checks the source, who may activate it and when, then runs the
 * steps of playing an ability (399–407) through the finalization pipeline
 * (`finalize.ts`), like a card: the ability goes on the chain as a Pending
 * item (402), the choices are made (403, the rules' `chooseHooks`), the total
 * cost is the chosen Base Cost through the `costHooks` (404, 204.1.b) and is
 * paid (405), [E] (:rb_exhaust:, 135.2.e.2), "kill this" and the discards
 * (chosen in step 2) included. FEPR then finalizes it
 * (407) and it waits on the chain until every player passes (377.3); its
 * handler (`PLAY_ABILITY`, `play.ts`) resolves the effect and reports
 * `abilityActivated` (377.2.a).
 *
 * Checks before step 1:
 * - the source works where it is: the board, unless the ability names another
 *   zone (380, 366.1; conservative: an ability off the board needs `zone`),
 *   and its text is not Inactive;
 * - the activating seat controls the source (378). A source always has a
 *   controller here (its owner when nobody took control, 378.1); a
 *   battlefield's ability belongs to the player who controls the battlefield,
 *   and nobody may activate it while it is uncontrolled (378.1 leaves it
 *   out). An ability marked `anyPlayer` (378.2) may be activated by any
 *   player while its source is on the board;
 * - the timing (381): the controller's Main Phase in a Neutral Open State,
 *   unless the ability has [Action] or [Reaction] (`timingOf`, 806, 813), and
 *   Priority (312.1);
 * - its "use only while…" condition (377.2.b) and its per-turn limit.
 *
 * An Add ability (its effect only Adds, 401.2, 430.2) resolves as soon as it
 * is finalized, and Priority and the passes in sequence stay as they were:
 * it never waits on the chain.
 *
 * Any rejection throws inside `applyIntent`'s `produce`, so the state is left
 * exactly as it was (358.5).
 */

import type { Draft } from "immer";
import { z } from "zod";
import { assertPriority, finalizeOldest, type ChainContext, type EngineRules } from "../chain";
import { hasCostComponentChoice } from "../costs";
import type { DecisionContinuation } from "../decision-kinds";
import { markCleanup } from "../cleanup";
import { InternalEngineError, rejecter, type Reject } from "../errors";
import { finalizeOrAsk, type ChooseHook, type FinalizationEnv } from "../finalize";
import { activateAbilityIntent, type IntentOf } from "../intents";
import { keywordsOf, timingOf } from "../keywords";
import {
  choosesWhilePlayed,
  PLAY_ABILITY,
  playTiming,
  timingAllows,
  type PlayAbilityPayload,
} from "../play";
import type { Reducer } from "../reducers";
import { recycleInOrder } from "../deck";
import { activatePayWith } from "../rune-abilities";
import {
  chainItemId,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstance,
  type ChainItem,
  type CardInstanceId,
  ContinuousEffect,
  Cost,
  DecisionValue,
  GameEvent,
  type GameState,
  type Seat,
} from "../types";
import type { EffectProvider } from "../layers";
import { locateCard, moveCard, type CardLocation } from "../zones";
import { trashZoneFor } from "../trash";
import type { Ability, ActivatedAbility } from "./ability";
import { attachedAbilities, equipAbilities } from "./equipment";
import { dependentKeywordAbilities } from "./dependent-keywords";
import { grantedAbilitiesOf } from "./granted";
import type { CostExpr } from "./cost";
import { evaluateCondition, objectsMatching, type EvalContext } from "./evaluate";
import type { ExecutorFrame, StepEnv } from "./interpreter";
import {
  objectCostBinding,
  objectCostChoiceKey,
  objectCostOptions,
  objectCostParts,
  type ObjectCostPart,
} from "./object-costs";
import { abilityUses, isInactive, markAbilityUsed, worksInZone } from "./passives";
import type { Step } from "./step";
import { addsUnresolvedC } from "./steps/resources";
import { watchesExhausted } from "./triggers";

/** The step kind that Adds to the Rune Pool (430, `steps/resources.ts`). */
export const ADD_STEP_KIND = "add";

/**
 * Whether `step` only Adds: a single Add, a sequence of them, or an Add
 * behind a cost of its own ("Pay any amount of Energy to Add that much [A]",
 * 204.3).
 */
function onlyAdds(step: Step): boolean {
  switch (step.kind) {
    case ADD_STEP_KIND:
      return true;
    case "sequence":
      return step.steps.length > 0 && step.steps.every(onlyAdds);
    case "payToDo":
      return onlyAdds(step.step);
    default:
      return false;
  }
}

/** 401.2, 430: an ability whose effect is an Add resolves as soon as it is finalized. */
export function isAddAbility(ability: ActivatedAbility): boolean {
  return onlyAdds(ability.effect);
}

/** The Base Costs of `ability`, in `costChoice` order (204.1.b). */
export function baseCostOptions(ability: ActivatedAbility): readonly CostExpr[] {
  return [ability.cost, ...(ability.alternativeCosts ?? [])];
}

/** The part of a cost paid from the Rune Pool (energy and power). */
export function poolCost(cost: CostExpr): Cost {
  return { energy: cost.energy ?? 0, power: [...(cost.power ?? [])] };
}

/**
 * The part of a cost paid by the cost payer: everything but energy, power,
 * [E], "Recycle this", the discards and the recycles from the trash (chosen in
 * step 2, `chooseCostDiscards` and `chooseCostRecycles`).
 */
export function otherCost(cost: CostExpr): CostExpr {
  return Object.fromEntries(
    Object.entries(cost).filter(
      ([key, value]) =>
        value !== undefined &&
        key !== "energy" &&
        key !== "power" &&
        key !== "exhaustSelf" &&
        key !== "recycleSelf" &&
        key !== "banishSelf" &&
        key !== "discard" &&
        key !== "recycleFromTrash",
    ),
  ) as CostExpr;
}

/** The key of the choice of the cards a cost discards (`AwaitedChoice.key`). */
export const COST_DISCARD_KEY = "cost:discard";

/** The cards of `seat`'s hand that can pay a discard cost (423.1.a). */
function discardableCards(
  state: GameState,
  discard: NonNullable<CostExpr["discard"]>,
  seat: Seat,
  evalCtx: EvalContext,
): CardInstanceId[] {
  const hand = state.players[seat].hand;
  return discard.filter === undefined
    ? [...hand]
    : objectsMatching(state, { ...discard.filter, zone: "hand" }, evalCtx).filter((id) =>
        hand.includes(id),
      );
}

/**
 * Step 2 (402, 357.2): the cards a "discard N" cost discards, chosen by the
 * player (423.1.a) among the cards of their hand that match its filter, kept
 * in the item's payload (`costDiscards`) for step 4. Fewer such cards than N:
 * the cost cannot be paid (203.3).
 */
function chooseCostDiscards(
  discard: NonNullable<CostExpr["discard"]>,
  seat: Seat,
  evalCtx: EvalContext,
): ChooseHook {
  return (draft, item, env) => {
    const options = discardableCards(draft as GameState, discard, seat, evalCtx);
    if (options.length < discard.count) {
      env.reject("cannot_pay_cost", `Not enough cards in hand to discard ${discard.count} (203.3)`);
    }
    const chosen = env.choose!(COST_DISCARD_KEY, seat, {
      kind: "chooseObjects",
      options,
      min: discard.count,
      max: discard.count,
      action: "discard",
    });
    if (chosen !== undefined) item.payload = { ...item.payload, costDiscards: chosen };
  };
}

/** The key of the choice of the cards a "Recycle N from your trash" cost recycles. */
export const COST_RECYCLE_KEY = "cost:recycleFromTrash";

/** The cards of `seat`'s trash that can pay a recycle-from-trash cost. */
function recyclableCards(
  state: GameState,
  recycle: NonNullable<CostExpr["recycleFromTrash"]>,
  seat: Seat,
  evalCtx: EvalContext,
): CardInstanceId[] {
  const trash = state.players[seat].trash;
  return recycle.filter === undefined
    ? [...trash]
    : objectsMatching(state, { ...recycle.filter, zone: "trash" }, evalCtx).filter((id) =>
        trash.includes(id),
      );
}

/**
 * Step 2 (402, 357.2): the cards a "Recycle N from your trash" cost recycles,
 * chosen by the player among the cards of their trash that match its filter,
 * kept in the item's payload (`costRecycled`) for step 4. Fewer such cards
 * than N: the cost cannot be paid (203.3).
 */
function chooseCostRecycles(
  recycle: NonNullable<CostExpr["recycleFromTrash"]>,
  seat: Seat,
  evalCtx: EvalContext,
): ChooseHook {
  return (draft, item, env) => {
    const options = recyclableCards(draft as GameState, recycle, seat, evalCtx);
    if (options.length < recycle.count) {
      env.reject(
        "cannot_pay_cost",
        `Not enough cards in trash to recycle ${recycle.count} (203.3)`,
      );
    }
    const chosen = env.choose!(COST_RECYCLE_KEY, seat, {
      kind: "chooseObjects",
      options,
      min: recycle.count,
      max: recycle.count,
      action: "recycle",
    });
    if (chosen !== undefined) item.payload = { ...item.payload, costRecycled: chosen };
  };
}

/**
 * Step 2 (402, 357.2): the objects an object cost part kills, exhausts,
 * recycles, returns or spends a Buff from, chosen by the player among the
 * legal ones and kept in the item's frame for the cost payer (`object-costs.ts`).
 */
function chooseCostObjects(
  parts: readonly ObjectCostPart[],
  seat: Seat,
  evalCtx: EvalContext,
): ChooseHook {
  return (draft: Draft<GameState>, item: Draft<ChainItem>, env: FinalizationEnv) => {
    for (const part of parts) {
      const options = objectCostOptions(draft as GameState, part, seat, evalCtx);
      if (part.count !== "anyNumber" && options.length < part.count) {
        env.reject(
          "cannot_pay_cost",
          `Not enough objects to ${part.kind} for the cost (${part.count} needed) (203.3)`,
        );
      }
      const range =
        part.count === "anyNumber"
          ? { min: 0, max: options.length }
          : { min: part.count, max: part.count };
      const chosen = env.choose!(objectCostChoiceKey(part.kind), seat, {
        kind: "chooseObjects",
        options,
        ...range,
        action: part.kind,
      });
      if (chosen === undefined) return;
      if (item.frame === undefined) {
        throw new InternalEngineError("An object cost choice needs the item's frame");
      }
      (item.frame.bindings as Record<string, CardInstanceId[] | number>)[
        objectCostBinding(part.kind)
      ] = (chosen as string[]).map((id) => id as CardInstanceId);
    }
  };
}

/** Step 4 (357.2): discards the cards chosen in step 2 (`chooseCostDiscards`). */
function payCostDiscards(
  draft: Draft<GameState>,
  item: Draft<ChainItem>,
  seat: Seat,
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[],
): GameEvent[] {
  const chosen = item.payload.costDiscards;
  if (!Array.isArray(chosen) || chosen.length === 0) return [];
  const zone = trashZoneFor(draft as GameState, defs, providers, seat);
  const cards = (chosen as CardInstanceId[]).map((id) => {
    if (!draft.players[seat].hand.includes(id)) {
      throw new InternalEngineError(`Cost discard ${id} is not in ${seat}'s hand`);
    }
    return moveCard(draft, id, { zone, seat });
  });
  return [{ kind: "discarded", seat, cards, random: false }];
}

/** Step 4 (357.2): recycles the cards chosen in step 2 (`chooseCostRecycles`). */
function payCostRecycles(
  draft: Draft<GameState>,
  item: Draft<ChainItem>,
  seat: Seat,
  defs: CardDefinitionMap,
): GameEvent[] {
  const chosen = item.payload.costRecycled;
  if (!Array.isArray(chosen) || chosen.length === 0) return [];
  const byOwner = new Map<Seat, CardInstanceId[]>();
  for (const id of chosen as CardInstanceId[]) {
    if (!draft.players[seat].trash.includes(id)) {
      throw new InternalEngineError(`Cost recycle ${id} is not in ${seat}'s trash`);
    }
    const card = draft.cards[id];
    if (card === undefined) {
      throw new InternalEngineError(`Cost recycle ${id} does not exist`);
    }
    const owned = byOwner.get(card.owner) ?? [];
    owned.push(id);
    byOwner.set(card.owner, owned);
  }
  const events: GameEvent[] = [];
  for (const [owner, owned] of byOwner) {
    const moved = recycleInOrder(draft, owner, owned, defs, events);
    events.push({ kind: "recycled", seat: owner, count: moved.length });
  }
  return events;
}

/* ---------------------------------------------------------------- */
/*  Before step 1                                                   */
/* ---------------------------------------------------------------- */

export interface Activation {
  readonly source: CardInstance;
  readonly def: CardDefinition;
  readonly ability: ActivatedAbility;
  readonly where: CardLocation;
}

/**
 * The activated abilities a card gets from outside its script: Equip, the
 * text of the cards attached to it (435.1.c) and the dependent keywords. They
 * depend on the state, so `legalIntents` and `findAbility` ask for them here.
 */
export function derivedActivatedAbilities(
  state: GameState,
  defs: CardDefinitionMap,
  sourceId: CardInstanceId,
  providers: EngineRules["effectProviders"] = [],
  effects?: readonly ContinuousEffect[],
): Ability[] {
  const keywords = keywordsOf(state, defs, sourceId, providers, effects);
  const defId = state.cards[sourceId]?.defId;
  const def = defId !== undefined && Object.hasOwn(defs, defId) ? defs[defId] : undefined;
  return [
    ...attachedAbilities(state, defs, sourceId),
    ...equipAbilities(keywords),
    ...dependentKeywordAbilities(keywords, def?.empowerLimit),
    ...grantedAbilitiesOf(state, defs, sourceId, providers, effects),
  ];
}

/** Every activated ability of `sourceId`, printed first, then the derived ones (see `findAbility`). */
export function activatedAbilitiesOf(
  state: GameState,
  defs: CardDefinitionMap,
  sourceId: CardInstanceId,
  providers: EngineRules["effectProviders"] = [],
  effects?: readonly ContinuousEffect[],
): ActivatedAbility[] {
  const defId = state.cards[sourceId]?.defId;
  const def = defId !== undefined && Object.hasOwn(defs, defId) ? defs[defId] : undefined;
  if (!def) return [];
  return [
    ...(def.abilities ?? []),
    ...derivedActivatedAbilities(state, defs, sourceId, providers, effects),
  ].filter((ability): ability is ActivatedAbility => ability.kind === "activated");
}

/** The source and its activated ability `abilityId`, working where the source is (380). */
export function findAbility(
  draft: Draft<GameState>,
  sourceId: CardInstanceId,
  abilityId: string,
  defs: Readonly<Record<string, CardDefinition>>,
  reject: Reject,
  providers: EngineRules["effectProviders"] = [],
): Activation {
  const source = Object.hasOwn(draft.cards, sourceId) ? draft.cards[sourceId] : undefined;
  if (!source) return reject("card_not_found", `No card ${sourceId}`);
  const def = Object.hasOwn(defs, source.defId) ? defs[source.defId] : undefined;
  if (!def) throw new InternalEngineError(`No definition ${source.defId} for ${sourceId}`);
  const derivedAbilities = () =>
    derivedActivatedAbilities(draft as GameState, defs, sourceId, providers);
  const ability =
    def.abilities?.find((candidate) => candidate.id === abilityId) ??
    derivedAbilities().find((candidate) => candidate.id === abilityId);
  if (ability?.kind !== "activated") {
    return reject("unknown_ability", `${def.name} has no activated ability ${abilityId}`);
  }
  const where = locateCard(draft as GameState, sourceId);
  if (where === null || !worksInZone(where, ability.zone)) {
    return reject(
      "unknown_ability",
      `${def.name}'s ability ${abilityId} does not work in ${where?.zone ?? "nowhere"} (380)`,
    );
  }
  if (isInactive(draft as GameState, sourceId)) {
    return reject("unknown_ability", `${def.name}'s text is Inactive (135.4)`);
  }
  return { source: source as CardInstance, def, ability, where };
}

/**
 * 378: who decides whether to activate the ability. A battlefield's belongs
 * to the player who controls it, and to nobody while it is uncontrolled;
 * anything else to its controller (378.1: its owner when nobody took it).
 */
export function activatorOf(state: GameState, { source, where }: Activation): Seat | null {
  if (where.zone === "battlefieldCard") return state.battlefields[where.battlefield]!.controller;
  return source.controller;
}

/** Whether `seat` may activate `act` (378): its controller, or anyone when `anyPlayer`. */
export function mayActivate(state: GameState, act: Activation, seat: Seat): boolean {
  if (act.ability.anyPlayer === true) {
    // The source has to be on the board for another player to use it.
    const where = locateCard(state, act.source.id);
    return (
      where !== null &&
      (where.zone === "base" || where.zone === "battlefield" || where.zone === "battlefieldCard")
    );
  }
  return activatorOf(state, act) === seat;
}

/** Within its limit this turn; "on each of your turns" only on its controller's. */
export function assertLimit(state: GameState, seat: Seat, act: Activation, reject: Reject): void {
  const { limit } = act.ability;
  if (limit === undefined) return;
  if (limit.per === "yourTurn" && state.turn.turnPlayer !== seat) {
    reject("ability_limit_reached", `${act.def.name}'s ability is usable only on your turn`);
  }
  const limitSeat = limit.perPlayer === true ? seat : undefined;
  if (abilityUses(state, act.source.id, act.ability.id, limitSeat) >= limit.times) {
    reject(
      "ability_limit_reached",
      `${act.def.name}'s ability was already used ${limit.times} time(s) this turn`,
    );
  }
}

/* ---------------------------------------------------------------- */
/*  Step 4: paying the parts outside the Rune Pool                  */
/* ---------------------------------------------------------------- */

/**
 * 135.2.e.2: [E] exhausts the source, which must be ready. Exhausted is a
 * status (124.2), so it marks a Cleanup (319.7).
 */
export function exhaustSource(
  draft: Draft<GameState>,
  act: Activation,
  reject: Reject,
  events?: GameEvent[],
  watches?: boolean,
): void {
  const card = draft.cards[act.source.id]!;
  if (card.exhausted) reject("card_exhausted", `${act.def.name} is exhausted`);
  card.exhausted = true;
  if (watches === true && events !== undefined) {
    events.push({
      kind: "exhausted",
      card: act.source.id,
      by: act.source.controller,
      implicit: true,
    });
  }
  markCleanup(draft, "statusChange");
}

/**
 * "Recycle this" (417): the source goes to the bottom of its owner's deck (a
 * rune to the Rune Deck), ready, as a new object (124). It leaves the board,
 * so it marks a Cleanup (319.6). Returns the new object's id.
 */
export function recycleSource(
  draft: Draft<GameState>,
  act: Activation,
  defs: Readonly<Record<string, CardDefinition>>,
  events?: GameEvent[],
): CardInstanceId {
  const [id] = recycleInOrder(draft, act.source.owner, [act.source.id], defs, events);
  markCleanup(draft, "boardChange");
  return id!;
}

/**
 * "Banish this" (203.1, 428): the source goes to its owner's Banishment as a
 * new object (124). It leaves the board, so it marks a Cleanup (319.6).
 * Returns the new object's id.
 */
export function banishSource(
  draft: Draft<GameState>,
  act: Activation,
  by: Seat,
  events?: GameEvent[],
): CardInstanceId {
  const owner = act.source.owner;
  const card = act.source.id;
  const id = moveCard(
    draft,
    card,
    { zone: "banishment", seat: owner },
    {
      ...(events === undefined ? {} : { events }),
      onArrival: (banishedId) => events?.push({ kind: "banished", card, owner, banishedId, by }),
    },
  );
  markCleanup(draft, "boardChange");
  return id;
}

/**
 * The parts of the cost that are neither the pool's nor [E] (XP, discards…),
 * paid by the rules' `costPayer` (the one `payToDo` uses). A part it cannot
 * pay makes the activation illegal (403.3). A `payAny` amount is bound into
 * the frame.
 */
export function payOthers(
  draft: Draft<GameState>,
  cost: CostExpr,
  frame: Draft<ExecutorFrame>,
  ctx: ChainContext,
  reject: Reject,
): void {
  const env: StepEnv = {
    frame: JSON.parse(JSON.stringify(frame)) as ExecutorFrame,
    evalCtx: {
      defs: ctx.defs,
      rules: ctx.rules,
      source: frame.source,
      controller: frame.controller,
      bindings: {},
    },
    ctx,
  };
  const payer = ctx.rules.costPayer;
  if (!payer.canPay(draft as GameState, cost, frame.controller, env)) {
    reject("cannot_pay_cost", `${frame.controller} cannot pay ${JSON.stringify(cost)}`);
  }
  const paid = payer.pay(draft, cost, frame.controller, env);
  if (cost.payAny) frame.bindings[cost.payAny.bind] = typeof paid === "number" ? paid : 0;
}

/* ---------------------------------------------------------------- */
/*  The intent                                                      */
/* ---------------------------------------------------------------- */

/**
 * 377, 399–407: activate an ability. Steps 1–5 run here through the pipeline;
 * step 6 (407) runs in FEPR right after, or here for an Add ability (401.2).
 */
export const activateAbility: Reducer<"activateAbility"> = (
  draft,
  intent,
  { defs, rules, reject },
) => activateWithAnswers(draft, intent, {}, { defs, rules, reject }, true);

/** The continuation of an activation waiting on a target choice: `resumeActivateAbility`. */
export const ACTIVATE_CHOICES_CONTINUATION = "activateChoices";

/** What an activation waiting on a choice keeps: the intent, the answers so far and the choice asked. */
const activateChoicesSchema = z.object({
  intent: activateAbilityIntent,
  key: z.string(),
  answers: z.record(
    z.string(),
    z.custom<DecisionValue>((value) => value !== undefined),
  ),
});

/**
 * Activates again with the new answer (like `resumePlayCard`): nothing but
 * `decide` or `concede` happened since it was asked; only Priority, taken
 * away while the decision waits (335), is not checked again.
 */
export const resumeActivateAbility: DecisionContinuation = (draft, answer, saved, ctx) => {
  const parsed = activateChoicesSchema.safeParse(saved);
  if (!parsed.success) throw new InternalEngineError("Malformed activation continuation");
  const { intent, answers, key } = parsed.data;
  ctx.events.push(
    ...activateWithAnswers(
      draft,
      intent,
      { ...answers, [key]: answer },
      { defs: ctx.defs, rules: ctx.rules, reject: rejecter(intent) },
      false,
    ),
  );
};

function activateWithAnswers(
  draft: Draft<GameState>,
  intent: IntentOf<"activateAbility">,
  answers: Readonly<Record<string, DecisionValue>>,
  { defs, rules, reject }: { defs: CardDefinitionMap; rules: EngineRules; reject: Reject },
  checkPriority: boolean,
): GameEvent[] {
  const { seat } = intent;
  if (draft.status.kind !== "playing") reject("game_not_started", "The game has not started");
  const act = findAbility(
    draft,
    intent.sourceId,
    intent.abilityId,
    defs,
    reject,
    rules.effectProviders,
  );
  const { ability, def, source } = act;

  if (addsUnresolvedC(ability.effect, def.domains)) {
    reject("invalid_target", `${def.name} has several domains: its Add [C] is not modelled`);
  }
  if (!mayActivate(draft as GameState, act, seat)) {
    const activator = activatorOf(draft as GameState, act);
    reject("not_controller", `${def.name} is controlled by ${activator ?? "nobody"} (378)`);
  }

  // 381, 806, 813: the ability's own timing, then Priority (312.1).
  const timing = playTiming(draft as GameState, seat);
  const keyword = timingOf(draft as GameState, defs, ability);
  if (!timingAllows(keyword, timing)) {
    reject(
      "invalid_timing",
      `${def.name}'s ability (${keyword === "normal" ? "no timing keyword" : keyword}) cannot ` +
        `be activated now: ${timing.showdown ? "Showdown" : "Neutral"} ` +
        `${timing.open ? "Open" : "Closed"}, ${timing.ownTurn ? "own" : "opponent's"} turn, ` +
        `${draft.turn.phase} phase (381)`,
    );
  }
  if (checkPriority) assertPriority(draft as GameState, seat, reject);

  const evalCtx: EvalContext = {
    defs,
    rules,
    source: source.id,
    controller: seat,
    bindings: {},
  };
  if (ability.condition && !evaluateCondition(draft as GameState, ability.condition, evalCtx)) {
    reject("condition_not_met", `${def.name}'s ability cannot be used now (377.2.b)`);
  }
  assertLimit(draft as GameState, seat, act, reject);

  // 204.1.b: with several Base Costs the player names one.
  const options = baseCostOptions(ability);
  if (options.length > 1 && intent.costChoice === undefined) {
    reject("invalid_intent", `Choose one of ${options.length} costs for ${def.name}'s ability`);
  }
  const baseCost = options[intent.costChoice ?? 0];
  if (baseCost === undefined) {
    return reject("invalid_intent", `${def.name}'s ability has no cost ${intent.costChoice}`);
  }

  // 203.3, 403.3: check every Base Cost part that does not depend on the
  // targets before any choice (#651, #670). Energy and Power stay for step 4:
  // Deflect and the "choose target" modifiers can change them once the targets
  // are chosen (809.1.c); checking them here would reject a play a valid target
  // makes payable. The parts the cost payer does not own are checked here too
  // (discard, recycle from trash, XP, the object and "this" parts).
  const checkEnv: StepEnv = {
    frame: {
      source: source.id,
      sourceType: "ability",
      controller: seat,
      bindings: {},
      targets: {},
      modes: [],
    },
    evalCtx,
    ctx: { defs, rules, events: [] },
  };
  const payerOnly = Object.fromEntries(
    Object.entries(baseCost).filter(
      ([key]) =>
        key !== "energy" &&
        key !== "power" &&
        key !== "exhaustSelf" &&
        key !== "discard" &&
        key !== "recycleFromTrash" &&
        key !== "recycleSelf",
    ),
  ) as CostExpr;
  if (baseCost.exhaustSelf === true && draft.cards[source.id]!.exhausted === true) {
    reject("card_exhausted", `${def.name} is exhausted`);
  }
  if (
    !rules.costPayer.canPay(draft as GameState, payerOnly, seat, checkEnv) ||
    (baseCost.discard !== undefined &&
      discardableCards(draft as GameState, baseCost.discard, seat, evalCtx).length <
        baseCost.discard.count) ||
    (baseCost.recycleFromTrash !== undefined &&
      recyclableCards(draft as GameState, baseCost.recycleFromTrash, seat, evalCtx).length <
        baseCost.recycleFromTrash.count)
  ) {
    reject("cannot_pay_cost", `${seat} cannot pay ${JSON.stringify(baseCost)}`);
  }

  const add = isAddAbility(ability);
  const objectParts = objectCostParts(baseCost);
  const before = { priority: draft.chain.priority, passes: [...draft.chain.passes] };
  const events: GameEvent[] = [];
  const ctx: ChainContext = { defs, rules, events };
  const frame: ExecutorFrame = {
    source: source.id,
    sourceType: "ability",
    controller: seat,
    bindings: {},
    targets: {},
    modes: [],
  };

  // 403.2–403.3: targets, asked before anything happens (`finalizeOrAsk`).
  const outcome = finalizeOrAsk(
    draft,
    {
      item: {
        kind: "ability",
        controller: seat,
        sourceId: source.id,
        payload: {
          type: PLAY_ABILITY,
          defId: def.id,
          ...(ability.id.startsWith("kw:") || ability.id.startsWith("grant:") ? { ability } : {}),
          baseCost: poolCost(baseCost),
        } satisfies PlayAbilityPayload,
        abilityId: ability.id,
        frame,
        ...(add ? { origin: "add" as const, addRestore: before } : {}),
      },
      baseCost: poolCost(baseCost),
      domains: def.domains,
      spendUse: { kind: "activatedAbility", sourceType: def.type },
      // 405: [E] and "Recycle this" while the source is surely where it was,
      // then the Add abilities of `payWith` (357.1.a, 430.3) and the parts
      // the cost payer handles.
      prepay: (d) => {
        // The item step 1 put on the chain (its id is only returned
        // afterwards). Nothing else is Pending: activating needed Priority.
        const item = () =>
          d.chain.items.findLast(
            (candidate) =>
              candidate.status === "pending" &&
              candidate.sourceId === source.id &&
              candidate.abilityId === ability.id,
          )!;
        const prepayEvents: GameEvent[] = [];
        if (baseCost.exhaustSelf) {
          exhaustSource(d, act, reject, prepayEvents, watchesExhausted(defs));
        }
        const recycleEvents: GameEvent[] = [];
        if (baseCost.recycleSelf) {
          // The effect reads the source where it went (an Add [C] its domain).
          const frame = item().frame!;
          frame.source = recycleSource(d, act, defs, recycleEvents);
        }
        let banishedSource: CardInstanceId | undefined;
        if (baseCost.banishSelf) {
          const where = locateCard(d as GameState, act.source.id);
          if (where?.zone !== "base" && where?.zone !== "battlefield") {
            reject("cannot_pay_cost", `${def.name} cannot pay "Banish this": it is not on board`);
          }
          banishedSource = banishSource(d, act, seat, recycleEvents);
          item().frame!.source = banishedSource;
        }
        const added = activatePayWith(d, seat, intent.payWith ?? [], timing, {
          defs,
          rules,
          reject,
        });
        added.push(...prepayEvents, ...recycleEvents);
        if (baseCost.discard)
          added.push(...payCostDiscards(d, item(), seat, defs, rules.effectProviders));
        if (baseCost.recycleFromTrash) {
          added.push(...payCostRecycles(d, item(), seat, defs));
        }
        const others = otherCost(baseCost);
        if (Object.keys(others).length > 0) {
          const paidOthers: GameEvent[] = [];
          payOthers(d, others, item().frame!, { ...ctx, events: paidOthers }, reject);
          added.push(...paidOthers);
        }
        if (banishedSource !== undefined) item().sourceId = banishedSource;
        return added;
      },
      ...(baseCost.discard !== undefined ||
      baseCost.recycleFromTrash !== undefined ||
      objectParts.length > 0
        ? {
            choose: (d, i, e) => {
              if (baseCost.discard !== undefined) {
                chooseCostDiscards(baseCost.discard, seat, evalCtx)(d, i, e);
              }
              if (baseCost.recycleFromTrash !== undefined) {
                chooseCostRecycles(baseCost.recycleFromTrash, seat, evalCtx)(d, i, e);
              }
              if (objectParts.length > 0) chooseCostObjects(objectParts, seat, evalCtx)(d, i, e);
            },
          }
        : {}),
      answers,
    },
    rules.finalization,
    { defs, reject, rules },
    choosesWhilePlayed(ability.effect) ||
      baseCost.discard !== undefined ||
      baseCost.recycleFromTrash !== undefined ||
      objectParts.length > 0 ||
      hasCostComponentChoice(
        draft as GameState,
        {
          id: chainItemId("prospective"),
          kind: "ability",
          controller: seat,
          status: "pending",
          sourceId: source.id,
          abilityId: ability.id,
          payload: { type: PLAY_ABILITY, defId: def.id },
          frame,
        },
        defs,
        rules.effectProviders,
      ),
    {
      continuation: ACTIVATE_CHOICES_CONTINUATION,
      saved: (key) => ({ intent, answers, key }) as unknown as DecisionValue,
    },
  );
  if ("asked" in outcome) return outcome.asked;
  events.push(...outcome.done.events);
  if (ability.limit !== undefined) {
    markAbilityUsed(
      draft,
      source.id,
      ability.id,
      ability.limit.perPlayer === true ? seat : undefined,
    );
  }

  if (add) {
    // 401.2, 430.2: it resolves now, and Priority does not change hands. An
    // Add effect that stops on a decision ("pay any amount", 204.3) gets them
    // back from its item's `addRestore` when it ends (`settleChain`).
    finalizeOldest(draft, ctx);
    if (!draft.resolving) {
      draft.chain.priority = before.priority;
      draft.chain.passes = before.passes;
    }
  }
  return events;
}
