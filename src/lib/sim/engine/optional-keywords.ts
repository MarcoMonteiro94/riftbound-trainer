/**
 * Keywords with a choice in step 2 and a charge in step 3 (355.1.a, 356.2.b):
 * [Accelerate] (805), [Repeat] (820) and [Show Off] (832).
 *
 * - **The choice** (`chooseOptionalKeywords`, step 2 of playing a card): one
 *   `yesNo` per keyword (355.1.a), asked through the pipeline's `choose` like
 *   a target. A cost that cannot be paid is not asked. The ones
 *   taken are kept in the item (`payload.optionalCosts`, the ids of
 *   `optionalChoicesOf`): `costs.ts` reads them for the total cost (356.2.b),
 *   and the handlers read them to act (Accelerate's entry, Repeat's extra
 *   executions).
 * - **The cost** (`keywordCostEffects`): each keyword is an optional
 *   additional cost, a `modifyCost.additional { optional: true }` effect on
 *   the card, with the id of the choice. The printed cost never changes.
 * - **Accelerate** (805.1.b): "as you play me, you may pay [1][C] as an
 *   additional cost; if you do, I enter ready". Paid, the unit gets a delayed
 *   replacement of its own `enterBoard` (805.6, `acceleratedEntry`), so
 *   another replacement of the entry competes with it by 370–373. Printed
 *   more than once it is one choice (805.4: redundant).
 * - **Repeat** (820.1.d): "pay [Cost] as an additional cost to execute the
 *   instructions again". Each instance is its own choice (separate), and
 *   each one paid is one more execution of the spell's effect, with the
 *   choices made again (820.2, `runSpellScript`).
 * - **Show Off** (832.1.c): "you may reveal [Object] from your hand and/or
 *   pick [Object] from among friendly game objects". Chosen as the card is
 *   played (a `chooseObjects`, `distinctNames` when the keyword says so);
 *   the hand ones are revealed. The objects are bound as `showedOff` (the
 *   second instance, 832.2: `showedOff2`...) for the card's effect and its
 *   Play Effects (832.1.c.1).
 *
 * Paying: once a "yes" is answered the pool holds what the rest of the play
 * needs, because the `decide` that answers it activates the runes that pay
 * the whole total (it `pays` it), so the `payWith` of the original `playCard`
 * is not used any more (`paidWithKeywords`).
 */

import { chooseExecutionModes } from "./dsl/modes";
import { chooseExecutionTargets } from "./dsl/targets";
import type { Draft } from "immer";
import type { ChainContext, EngineRules } from "./chain";
import { DELAYED_STEP_HANDLERS } from "./dsl/delayed";
import { isDynamicAmount } from "./dsl/amount";
import { costOfCard } from "./card-cost";
import { isPrintedCostValue } from "./dsl/keyword";
import type { CostExpr, ObjectCostCount } from "./dsl/cost";
import type { PoolCostExpr } from "./dsl/effect-ops";
import { objectsMatching, type BoundValue, type EvalContext } from "./dsl/evaluate";
import type { ObjectFilter } from "./dsl/filter";
import type { ExecutorFrame, StepEnv } from "./dsl/interpreter";
import { SHOW_OFF_BINDING, type KeywordId, type ShowOffSpec } from "./dsl/keyword";
import type { CreateDelayedStep } from "./dsl/step";
import {
  OBJECT_COST_KINDS,
  objectCostBinding,
  objectCostOptions,
  objectCostParts,
  type CostObjectKind,
  type ObjectCostPart,
} from "./dsl/object-costs";
import { frameOfItem } from "./dsl/targets";
import { InternalEngineError, type Reject } from "./errors";
import { totalCostOf, type ChooseHook } from "./finalize";
import { keywordsOf } from "./keywords";
import type { EffectProvider } from "./layers";
import { activeEffects } from "./dsl/passives";
import { COST_EFFECTS } from "./effect-filters";
import {
  costEffectsFor,
  tryOptionalAdditionalComponents,
  undecidedOptionalAdditionalComponentKeys,
} from "./costs";
import { decisionPayment } from "./payment";
import { spendContext } from "./runes";
import { perform } from "./replacement";
import { canSpendXp } from "./dsl/steps/status";
import {
  isUnitLike,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type ChainItem,
  type ContinuousEffect,
  type Cost,
  type GameEvent,
  type GameState,
  type Seat,
} from "./types";
import { locateCard, moveCard } from "./zones";
import { trashZoneFor } from "./trash";

/** The keywords of this module. */
export type OptionalKeywordId = Extract<KeywordId, "accelerate" | "repeat" | "showOff">;

/** 805.1.b: [1][C]. */
const ACCELERATE_COST: PoolCostExpr = { energy: 1, power: ["C"] };

/** One optional choice of playing a card. */
export interface OptionalChoice {
  /** `kw:accelerate`, `kw:repeat:<n>`, `kw:showOff:<n>` (n: among the instances of the keyword). */
  readonly id: string;
  /** Stable across trial plays, whose new object ids may differ. */
  readonly choiceKey?: string;
  readonly keyword?: OptionalKeywordId;
  /** The additional cost it adds when taken (Accelerate, Repeat). */
  readonly cost?: CostExpr;
  /** What it picks when taken (Show Off). */
  readonly showOff?: ShowOffSpec;
  /** For a scripted optional additional cost, the effect's source (e.g. a legend). */
  readonly sourceId?: CardInstanceId;
}

/** The binding name of the `index`th (from 0) [Show Off] of a card (832.2). */
export function showOffBinding(index: number): string {
  return index === 0 ? SHOW_OFF_BINDING : `${SHOW_OFF_BINDING}${index + 1}`;
}

function poolCostOf(cost: CostExpr): PoolCostExpr {
  return {
    ...(cost.energy === undefined ? {} : { energy: cost.energy }),
    ...(cost.power === undefined ? {} : { power: cost.power }),
  };
}

function hasPoolPart(cost: CostExpr): boolean {
  return (cost.energy ?? 0) > 0 || (cost.power ?? []).length > 0;
}

/**
 * The optional choices `cardId` has when played now: its printed or granted
 * [Accelerate] (units; one choice however many times, 805.4), [Repeat]
 * (spells; one per instance) and [Show Off] (one per instance, 832.2), in
 * the order of its keywords. Pure.
 */
function keywordChoicesOf(
  state: GameState,
  defs: CardDefinitionMap,
  cardId: CardInstanceId,
  providers: readonly EffectProvider[] = [],
  effects?: readonly ContinuousEffect[],
): OptionalChoice[] {
  const card = Object.hasOwn(state.cards, cardId) ? state.cards[cardId] : undefined;
  const def = card !== undefined && Object.hasOwn(defs, card.defId) ? defs[card.defId] : undefined;
  if (def === undefined) return [];
  const out: OptionalChoice[] = [];
  const seen = new Map<KeywordId, number>();
  for (const keyword of keywordsOf(state, defs, cardId, providers, effects)) {
    if (keyword.id !== "accelerate" && keyword.id !== "repeat" && keyword.id !== "showOff") {
      continue;
    }
    const index = seen.get(keyword.id) ?? 0;
    seen.set(keyword.id, index + 1);
    if (keyword.id === "accelerate") {
      if (isUnitLike(state, def, cardId)) {
        out.push({ id: "kw:accelerate", keyword: "accelerate", cost: ACCELERATE_COST });
      }
    } else if (keyword.id === "repeat") {
      if (def.type !== "spell" || typeof keyword.value !== "object" || keyword.value === null) {
        continue;
      }
      const cost = isPrintedCostValue(keyword.value)
        ? costOfCard(cardId, state, defs)
        : !isDynamicAmount(keyword.value)
          ? (keyword.value as CostExpr)
          : undefined;
      if (cost === undefined) continue;
      out.push({ id: `kw:repeat:${index}`, keyword: "repeat", cost });
    } else if (keyword.showOff !== undefined) {
      out.push({ id: `kw:showOff:${index}`, keyword: "showOff", showOff: keyword.showOff });
    }
  }
  return out;
}

/** Keyword choices plus the active script-declared optional additional costs. */
export function optionalChoicesOf(
  state: GameState,
  defs: CardDefinitionMap,
  cardId: CardInstanceId,
  providers: readonly EffectProvider[] = [],
): OptionalChoice[] {
  const card = Object.hasOwn(state.cards, cardId) ? state.cards[cardId] : undefined;
  if (!card) return [];
  const item = { kind: "card", sourceId: cardId, controller: card.controller } as ChainItem;
  const effects = activeEffects(state, defs, providers, COST_EFFECTS);
  const scripted = costEffectsFor(item, effects, state, defs, providers).flatMap(
    (effect, index): OptionalChoice[] =>
      effect.op.additional?.optional === true
        ? [
            {
              id: effect.id,
              choiceKey: `script:${index}`,
              cost: effect.op.additional.cost,
              sourceId: effect.sourceId,
            },
          ]
        : [],
  );
  return [...keywordChoicesOf(state, defs, cardId, providers, effects), ...scripted];
}

/* ---------------------------------------------------------------- */
/*  The cost (356.2.b)                                              */
/* ---------------------------------------------------------------- */

/**
 * The optional additional costs of the keywords of the card `item` plays, as
 * `modifyCost` effects with the id of their choice: `totalCost` charges the
 * ones the item's `payload.optionalCosts` lists. Not an effect of the game:
 * only the cost hook reads them.
 */
export function keywordCostEffects(
  state: GameState,
  item: ChainItem,
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[] = [],
  effects?: readonly ContinuousEffect[],
): ContinuousEffect[] {
  if (item.kind !== "card" || item.sourceId === undefined) return [];
  const source = item.sourceId;
  return keywordChoicesOf(state, defs, source, providers, effects)
    .filter((choice) => choice.cost !== undefined && hasPoolPart(choice.cost))
    .map((choice): ContinuousEffect => ({
      id: choice.id,
      timestamp: 0,
      sourceId: source,
      target: source,
      layer: null,
      duration: "thisTurn",
      op: {
        kind: "modifyCost",
        additional: { cost: poolCostOf(choice.cost!), optional: true },
      },
    }));
}

/** The ids of the optional choices a play took (`payload.optionalCosts`). */
export function optionalCostsOf(item: Pick<ChainItem, "payload">): string[] {
  const chosen = item.payload.optionalCosts;
  return Array.isArray(chosen) ? chosen.filter((id): id is string => typeof id === "string") : [];
}

/**
 * Whether the play of `item` took an additional cost: the `decide` that said
 * "yes" paid the whole total, so the `payWith` of the `playCard` is not used.
 */
export function paidWithKeywords(item: Pick<ChainItem, "payload"> | undefined): boolean {
  return item !== undefined && optionalCostsOf(item).length > 0;
}

/* ---------------------------------------------------------------- */
/*  Step 2: the choices                                             */
/* ---------------------------------------------------------------- */

/** The key of the yes/no of `choice` among a play's choices (`FinalizationRequest.answers`). */
export function optionalChoiceKey(id: string): string {
  return `optional:${id}`;
}

/** The key of the objects a [Show Off] picks. */
export function showOffChoiceKey(id: string): string {
  return `showOff:${id}`;
}

/** Whether the play of `cardId` has an optional choice to make (so it may need the player). */
export function hasOptionalChoices(
  state: GameState,
  defs: CardDefinitionMap,
  cardId: CardInstanceId,
  providers: readonly EffectProvider[] = [],
): boolean {
  return optionalChoicesOf(state, defs, cardId, providers).length > 0;
}

/**
 * The objects a [Show Off] may reveal or pick (832.1.c): the friendly ones
 * in `controller`'s hand (revealed) and on the board (picked) that match the
 * keyword's filter, in the order of `state.cards`.
 */
export function showOffOptions(
  state: GameState,
  ctx: EvalContext,
  spec: ShowOffSpec,
): CardInstanceId[] {
  const base = { ...spec.filter, controller: "friendly" as const };
  return [
    ...objectsMatching(state, { ...base, zone: "hand" }, ctx),
    ...objectsMatching(state, { ...base, zone: "board" }, ctx),
  ];
}

/** Whether `spec` can be satisfied with `options` ("different names" included). */
function satisfiable(
  state: GameState,
  defs: CardDefinitionMap,
  spec: ShowOffSpec,
  options: readonly CardInstanceId[],
): boolean {
  if (options.length < spec.count) return false;
  if (spec.distinctNames !== true) return true;
  const names = new Set(
    options.map((id) => defs[state.cards[id]!.defId]?.name).filter((name) => name !== undefined),
  );
  return names.size >= spec.count;
}

/* ---------------------------------------------------------------- */
/*  Non-pool parts of an optional keyword cost (820.1.d)            */
/* ---------------------------------------------------------------- */

type CostChoiceMap = Record<string, Record<string, CardInstanceId[]>>;

function costChoiceMapOf(item: Pick<ChainItem, "payload">): CostChoiceMap {
  const raw = item.payload.additionalChoices;
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: CostChoiceMap = {};
  for (const [id, parts] of Object.entries(raw as Record<string, unknown>)) {
    if (parts === null || typeof parts !== "object" || Array.isArray(parts)) continue;
    const byPart: Record<string, CardInstanceId[]> = {};
    for (const [part, ids] of Object.entries(parts as Record<string, unknown>)) {
      if (!Array.isArray(ids)) continue;
      byPart[part] = ids
        .filter((value): value is string => typeof value === "string")
        .map((id) => id as CardInstanceId);
    }
    out[id] = byPart;
  }
  return out;
}

function chosenIdsOf(item: Pick<ChainItem, "payload">, id: string, kind: string): CardInstanceId[] {
  return costChoiceMapOf(item)[id]?.[kind] ?? [];
}

interface KeywordCostPart {
  readonly kind: "discard" | CostObjectKind;
  readonly count: ObjectCostCount;
  readonly filter?: ObjectFilter;
  readonly object?: ObjectCostPart;
}

function keywordCostParts(cost: CostExpr): KeywordCostPart[] {
  const parts: KeywordCostPart[] = [];
  if (cost.discard !== undefined) {
    parts.push({ kind: "discard", count: cost.discard.count, filter: cost.discard.filter });
  }
  for (const part of objectCostParts(cost)) {
    parts.push({ kind: part.kind, count: part.count, filter: part.filter, object: part });
  }
  return parts;
}

function partOptions(
  state: GameState,
  seat: Seat,
  sourceId: CardInstanceId | undefined,
  defs: CardDefinitionMap,
  rules: Pick<EngineRules, "effectProviders"> | undefined,
  part: KeywordCostPart,
  exclude: ReadonlySet<CardInstanceId>,
): CardInstanceId[] {
  const ctx: EvalContext = {
    defs,
    rules: { effectProviders: rules?.effectProviders ?? [] },
    source: sourceId ?? null,
    controller: seat,
    bindings: {},
  };
  if (part.kind === "discard") {
    const filter =
      part.filter === undefined
        ? { zone: "hand" as const }
        : { ...part.filter, zone: "hand" as const };
    return objectsMatching(state, filter, ctx).filter(
      (id) => state.players[seat].hand.includes(id) && !exclude.has(id),
    );
  }
  const objectPart: ObjectCostPart = part.object ?? {
    kind: part.kind as CostObjectKind,
    count: part.count,
    filter: part.filter ?? {},
  };
  return objectCostOptions(state, objectPart, seat, ctx).filter((id) => !exclude.has(id));
}

function canPayKeywordCost(
  state: GameState,
  seat: Seat,
  sourceId: CardInstanceId | undefined,
  defs: CardDefinitionMap,
  rules: Pick<EngineRules, "effectProviders"> | undefined,
  cost: CostExpr,
): boolean {
  if (cost.exhaustSelf) {
    if (sourceId === undefined) return false;
    const card = state.cards[sourceId];
    const where = locateCard(state, sourceId);
    if (
      !card ||
      card.exhausted ||
      (where?.zone !== "base" && where?.zone !== "battlefield" && where?.zone !== "legendZone")
    ) {
      return false;
    }
  }
  const parts = keywordCostParts(cost);
  if (parts.length === 0 && (cost.spendXp ?? 0) === 0) return true;
  const used = new Set<CardInstanceId>();
  for (const part of parts) {
    const options = partOptions(state, seat, sourceId, defs, rules, part, used);
    if (part.count === "anyNumber") {
      if (options.length === 0) return false;
      continue;
    }
    if (options.length < part.count) return false;
    for (const id of options.slice(0, part.count)) used.add(id);
  }
  const xp = cost.spendXp ?? 0;
  return xp === 0 || canSpendXp(state, seat, xp);
}

function selectKeywordCostParts(
  draft: Draft<GameState>,
  item: Draft<ChainItem>,
  choiceId: string,
  cost: CostExpr,
  seat: Seat,
  sourceId: CardInstanceId,
  env: Parameters<ChooseHook>[2],
  takenIds: readonly string[],
): "done" | "waiting" {
  const parts = keywordCostParts(cost);
  if (parts.length === 0) return "done";
  const { rules, choose } = env;
  if (!rules || !choose) {
    throw new InternalEngineError("chooseOptionalKeywords needs the rules and a chooser");
  }
  const state = draft as GameState;
  const choices = costChoiceMapOf(item as ChainItem);
  const used = new Set<CardInstanceId>();
  // Two accepted Repeat costs cannot pay with the same card or object.
  for (const taken of takenIds) {
    for (const ids of Object.values(choices[taken] ?? {})) {
      for (const id of ids) used.add(id);
    }
  }
  const choice: Record<string, CardInstanceId[]> = { ...(choices[choiceId] ?? {}) };
  for (const [index, part] of parts.entries()) {
    const options = partOptions(state, seat, sourceId, env.defs, rules, part, used);
    const range =
      part.count === "anyNumber"
        ? { min: 0, max: options.length }
        : { min: part.count, max: part.count };
    const chosen = choose(`optionalcost:${choiceId}:${part.kind}:${index}`, seat, {
      kind: "chooseObjects",
      options,
      ...range,
      action: part.kind,
    });
    if (chosen === undefined) return "waiting";
    const picked = (chosen as string[]).map((id) => id as CardInstanceId);
    choice[part.kind] = picked;
    for (const id of picked) used.add(id);
    choices[choiceId] = choice;
    item.payload = { ...item.payload, additionalChoices: { ...choices } };
  }
  return "done";
}

/**
 * Step 4 (357.2): pays the non-pool parts of the optional keyword costs the
 * play took (a [Repeat] paid with "Discard 1", a unit, XP…). The Energy and
 * Power part is already in the total (`keywordCostEffects`).
 */
export function payOptionalKeywordCosts(
  draft: Draft<GameState>,
  item: Draft<ChainItem>,
  seat: Seat,
  env: { defs: CardDefinitionMap; rules: ChainContext["rules"] },
  reject: Reject,
): GameEvent[] {
  if (item.kind !== "card" || item.sourceId === undefined) return [];
  const paid = optionalCostsOf(item);
  if (paid.length === 0) return [];
  const state = draft as GameState;
  const choices = optionalChoicesOf(state, env.defs, item.sourceId, env.rules.effectProviders);
  const events: GameEvent[] = [];
  for (const id of paid) {
    const choice = choices.find((candidate) => candidate.id === id);
    const cost = choice?.cost;
    if (cost === undefined) continue;
    if (choice?.keyword === "accelerate" || choice?.keyword === "showOff") continue;
    if (cost.discard !== undefined) {
      const ids = chosenIdsOf(item, id, "discard");
      if (ids.length !== cost.discard.count) {
        return reject("cannot_pay_cost", `The [Repeat] cost chose no cards to discard (203.3)`);
      }
      const zone = trashZoneFor(draft as GameState, env.defs, env.rules.effectProviders, seat);
      const moved: CardInstanceId[] = [];
      for (const cardId of ids) {
        if (!draft.players[seat].hand.includes(cardId)) {
          return reject("cannot_pay_cost", `The card to discard is not in hand (203.3)`);
        }
        moved.push(moveCard(draft, cardId, { zone, seat }));
      }
      events.push({ kind: "discarded", seat, cards: moved, random: false });
    }
    const objectParts = objectCostParts(cost);
    for (const part of objectParts) {
      const count = chosenIdsOf(item, id, part.kind).length;
      if (part.count !== "anyNumber" && count !== part.count) {
        return reject("cannot_pay_cost", `The [Repeat] cost chose no objects to pay with (203.3)`);
      }
    }
    const xp = cost.spendXp ?? 0;
    if (!canSpendXp(state, seat, xp)) {
      return reject("cannot_pay_cost", `Not enough XP to pay the [Repeat] cost (203.3)`);
    }
    if (objectParts.length === 0 && xp === 0) continue;
    const payerCost: CostExpr = {
      ...(xp === 0 ? {} : { spendXp: xp }),
      ...(cost.exhaustSelf ? { exhaustSelf: true as const } : {}),
      ...(cost.recycleSelf ? { recycleSelf: true as const } : {}),
      ...(cost.killSelf ? { killSelf: true as const } : {}),
      ...Object.fromEntries(
        OBJECT_COST_KINDS.filter((kind) => cost[kind] !== undefined).map((kind) => [
          kind,
          cost[kind],
        ]),
      ),
    };
    const baseFrame = item.frame ?? (frameOfItem(item as ChainItem) as Draft<ExecutorFrame>);
    const bindings = { ...baseFrame.bindings } as Record<string, BoundValue>;
    for (const part of objectParts) {
      bindings[objectCostBinding(part.kind)] = chosenIdsOf(item, id, part.kind);
    }
    const sourceId = choice?.sourceId ?? item.sourceId;
    const frame = {
      ...baseFrame,
      source: sourceId,
      controller: seat,
      bindings,
    } as ExecutorFrame;
    const stepEnv: StepEnv = {
      frame,
      evalCtx: {
        defs: env.defs,
        rules: env.rules,
        source: sourceId,
        controller: seat,
        bindings,
      },
      ctx: { defs: env.defs, rules: env.rules, events },
    };
    if (!env.rules.costPayer.canPay(state, payerCost, seat, stepEnv)) {
      return reject("cannot_pay_cost", `The optional additional cost cannot be paid (203.3)`);
    }
    env.rules.costPayer.pay(draft, payerCost, seat, stepEnv);
  }
  return events;
}

/**
 * Step 2 (355.1.a): the yes/no of every optional keyword of the card played,
 * then what a [Show Off] taken picks. A cost that cannot be paid (public:
 * the pool and the runes) is not asked; a [Show Off] always is, because
 * whether a set exists depends on the hand (the question would tell, 128). The first one still to answer ends
 * the pass (the play is made again with its answer); the ones after it are
 * asked in turn.
 */
export function chooseOptionalKeywords(
  def: CardDefinition,
  baseCost: Cost,
  phase: "showOff" | "costs",
): ChooseHook {
  return (draft, item, env) => {
    const { rules, choose } = env;
    if (item.kind !== "card" || item.sourceId === undefined) return;
    if (!rules || !choose) {
      throw new InternalEngineError("chooseOptionalKeywords needs the rules and a chooser");
    }
    const state = draft as GameState;
    const choices = optionalChoicesOf(state, env.defs, item.sourceId, rules.effectProviders).filter(
      (choice) => (phase === "showOff" ? choice.showOff !== undefined : choice.cost !== undefined),
    );
    if (choices.length === 0) return;
    const seat = item.controller;
    const evalCtx: EvalContext = {
      defs: env.defs,
      rules,
      source: item.sourceId,
      controller: seat,
      bindings: {},
    };
    const taken: string[] = optionalCostsOf(item).filter((id) => id.startsWith("addcost:"));
    let showOffs = 0;
    for (const choice of choices) {
      const request = (() => {
        if (choice.cost !== undefined) {
          if (
            !canPayKeywordCost(
              state,
              seat,
              choice.sourceId ?? item.sourceId,
              env.defs,
              rules,
              choice.cost,
            )
          ) {
            return null;
          }
          // What "yes" pays: the total with this one, in `yesNo`'s `pays` (383.3.b).
          const candidate: ChainItem = {
            ...structured(item),
            payload: { ...item.payload, optionalCosts: [...taken, choice.id] },
          };
          const payment = tryOptionalAdditionalComponents(
            candidate,
            undecidedOptionalAdditionalComponentKeys(
              state,
              candidate,
              env.defs,
              rules.effectProviders,
            ),
            (trying) => {
              const total = totalCostOf(state, trying, baseCost, rules.finalization, env);
              return decisionPayment(
                state,
                seat,
                total,
                env.defs,
                def.domains,
                rules,
                spendContext(state, { kind: "playCard", cardType: def.type }),
              ) === null
                ? null
                : { total };
            },
          );
          if (payment === null) return null;
          const total = payment.total;
          return {
            kind: "yesNo" as const,
            yesViable: true,
            ...(choice.keyword === undefined ? {} : { keyword: choice.keyword }),
            pays: {
              cost: total,
              domains: def.domains,
              use: { kind: "playCard" as const, cardType: def.type },
            },
          };
        }
        // Whether a set exists depends on the hand: the question is always asked,
        // and "yes" is only viable with a set (the opponent sees two options either way, 128).
        const spec = choice.showOff!;
        const viable = satisfiable(state, env.defs, spec, showOffOptions(state, evalCtx, spec));
        return {
          kind: "yesNo" as const,
          yesViable: viable,
          ...(choice.keyword === undefined ? {} : { keyword: choice.keyword }),
        };
      })();
      if (request === null) continue;
      // The objects a non-pool cost pays with are chosen before the yes/no,
      // so "yes" completes the play (as printed additional costs do).
      const earlierAwaits = env.hasAwaitingChoice?.() === true;
      if (
        choice.cost !== undefined &&
        item.sourceId !== undefined &&
        selectKeywordCostParts(
          draft,
          item,
          choice.id,
          choice.cost,
          seat,
          choice.sourceId ?? item.sourceId,
          env,
          taken,
        ) === "waiting"
      ) {
        if (choice.cost !== undefined && earlierAwaits) env.markPendingCostChoice?.();
        break;
      }
      const earlierAwaitsYes = env.hasAwaitingChoice?.() === true;
      const yes = choose(optionalChoiceKey(choice.choiceKey ?? choice.id), seat, request);
      // Awaiting the answer: the questions after it are asked once it is known.
      if (yes === undefined) {
        if (choice.cost !== undefined && earlierAwaitsYes) env.markPendingCostChoice?.();
        break;
      }
      if (yes !== true) {
        if (choice.cost !== undefined) {
          const choices = costChoiceMapOf(item as ChainItem);
          if (choices[choice.id] !== undefined) {
            delete choices[choice.id];
            item.payload = { ...item.payload, additionalChoices: { ...choices } };
          }
        } else if (choice.keyword === "showOff") {
          recordShowOff(draft, item, showOffBinding(showOffs), [], env);
          showOffs += 1;
        }
        continue;
      }
      if (choice.cost !== undefined) {
        taken.push(choice.id);
        item.payload = { ...item.payload, optionalCosts: [...taken] };
        continue;
      }
      const spec = choice.showOff!;
      const options = showOffOptions(state, evalCtx, spec);
      const picked = choose(showOffChoiceKey(choice.id), seat, {
        kind: "chooseObjects",
        options,
        min: spec.count,
        max: spec.count,
        ...(spec.distinctNames ? { distinctNames: true as const } : {}),
      });
      if (picked === undefined) break;
      recordShowOff(draft, item, showOffBinding(showOffs), picked as CardInstanceId[], env);
      showOffs += 1;
    }
  };
}

function structured(item: Draft<ChainItem>): ChainItem {
  return JSON.parse(JSON.stringify(item)) as ChainItem;
}

/**
 * 832.1.c: the objects chosen are bound for the linked effect; the ones from
 * the hand are revealed to every player (425).
 */
function recordShowOff(
  draft: Draft<GameState>,
  item: Draft<ChainItem>,
  binding: string,
  ids: readonly CardInstanceId[],
  env: Parameters<ChooseHook>[2],
): void {
  item.frame ??= frameOfItem(item as ChainItem) as Draft<ExecutorFrame>;
  (item.frame.bindings as Record<string, BoundValue>)[binding] = [...ids];
  for (const card of ids) {
    if (locateCard(draft as GameState, card)?.zone !== "hand") continue;
    perform(
      draft,
      { kind: "reveal", card, seat: item.controller },
      { rules: env.rules!, defs: env.defs, ...(env.events ? { events: env.events } : {}) },
    );
  }
}

/* ---------------------------------------------------------------- */
/*  Accelerate (805.6)                                              */
/* ---------------------------------------------------------------- */

/** Whether the play of `item` paid for [Accelerate]. */
export function acceleratePaid(item: Pick<ChainItem, "payload">): boolean {
  return optionalCostsOf(item).includes("kw:accelerate");
}

/**
 * 805.6: paying for [Accelerate] creates a delayed replacement of the unit's
 * own entry: "as I enter, I enter ready". It is a replacement of
 * `enterBoard` like any other (370–373), applied by the `perform` that
 * follows; it ends with the entry or with the turn.
 */
export function acceleratedEntry(
  draft: Draft<GameState>,
  item: ChainItem,
  ctx: ChainContext,
): void {
  const source = item.sourceId;
  if (source === undefined) throw new InternalEngineError("A played unit has no source");
  const frame: ExecutorFrame = {
    source,
    controller: item.controller,
    bindings: {},
    targets: {},
    modes: [],
  };
  const env: StepEnv = {
    frame,
    evalCtx: {
      defs: ctx.defs,
      rules: ctx.rules,
      source,
      controller: item.controller,
      bindings: {},
    },
    ctx,
  };
  const step: CreateDelayedStep = {
    kind: "createDelayed",
    delayed: {
      window: { duration: "thisTurn", once: true },
      ability: {
        id: "kw:accelerate",
        kind: "replacement",
        event: "enterBoard",
        filter: { self: true },
        mode: "as",
        replaceWith: [{ kind: "modifyEntry", exhausted: false }],
      },
    },
  };
  DELAYED_STEP_HANDLERS.createDelayed!.run(draft, step, env);
}

/* ---------------------------------------------------------------- */
/*  Repeat (820.1.d)                                                */
/* ---------------------------------------------------------------- */

/** How many [Repeat] the play of `item` paid for: that many more executions. */
export function repeatsPaid(item: Pick<ChainItem, "payload">): number {
  return optionalCostsOf(item).filter((id) => id.startsWith("kw:repeat:")).length;
}

/**
 * 820.2: the modes and targets of each additional execution are chosen as the
 * spell is played, in the same step and the same way as the first one's, so
 * they are on the Chain item and in its cost (809.1.c) before it is paid.
 */
export const chooseRepeatChoices: ChooseHook = (draft, item, env) => {
  for (let execution = 2; execution <= repeatsPaid(item) + 1; execution += 1) {
    if (!chooseExecutionModes(draft, item, env, execution)) return;
    chooseExecutionTargets(draft, item, env, execution);
  }
};
