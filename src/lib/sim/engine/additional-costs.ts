/**
 * Printed additional costs of cards (204.2, 356.2) beyond the keyword ones
 * (Accelerate, Repeat, Show Off): paying Energy or Power, discarding cards,
 * killing / exhausting / recycling objects, returning a gear and spending XP
 * or buffs.
 *
 * - Every `AdditionalCostSpec` of the card is a cost of its own, mandatory or
 *   optional (one `yesNo`, 356.2.b). A cost that cannot be paid is not offered;
 *   a mandatory one that cannot be paid makes the play illegal (203.3).
 * - The choice is made in step 2 (`chooseAdditionalCosts`): object costs pick
 *   their objects first (so a discount that reads them, Atakhan, knows the
 *   total before the `yesNo` `pays`), then the optional `yesNo`.
 * - The Energy and Power go into the Total Cost at 356.2, before increases
 *   (356.3) and Deflect (356.2.a.2), as `additionalCostEffects`; when the cost
 *   is paid its `paid` modifiers join 356.1.b ("ignore") and 356.4
 *   ("cost less").
 * - The other parts are paid at step 4 (`payAdditionalCosts`), from the objects
 *   chosen in step 2. What the play paid is recorded on its Chain Item
 *   (`payload.paidAdditional`), in the play's frame (`frame.paidAdditional`)
 *   for the condition `paidAdditional`, and its objects are bound in
 *   `frame.bindings` (`spec.bind` or `additional:<id>`).
 */

import type { Draft } from "immer";
import { markCleanup } from "./cleanup";
import { killUnits } from "./damage";
import { recycledEvent, recycleInOrder } from "./deck";
import type { AdditionalCostSpec, CostExpr, ObjectCost, ObjectCostCount } from "./dsl/cost";
import { evaluateCondition, objectsMatching, type EvalContext } from "./dsl/evaluate";
import { EFFECT_PROVIDERS } from "./dsl/passives";
import { frameOfItem, targetSpecsOf } from "./dsl/targets";
import type { Step } from "./dsl/step";
import { BUFF_COUNTER, canSpendXp, counterCount } from "./dsl/steps/status";
import type { ExecutorFrame } from "./dsl/interpreter";
import type { EngineRules } from "./chain";
import type { EffectProvider } from "./layers";
import { InternalEngineError, type Reject } from "./errors";
import { tryOptionalAdditionalComponents, undecidedOptionalAdditionalComponentKeys } from "./costs";
import { totalCostOf, type ChooseHook } from "./finalize";
import { decisionPayment } from "./payment";
import { spendContext } from "./runes";
import { optionalChoiceKey, optionalCostsOf } from "./optional-keywords";
import {
  cardInstanceId,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type ChainItem,
  type ContinuousEffect,
  type Cost,
  type GameEvent,
  type GameState,
  type Location,
  type PowerSymbol,
  type Seat,
} from "./types";
import { locateCard, moveCard } from "./zones";
import { locationOf } from "./query";
import { trashZoneFor } from "./trash";

/** The optional choice id of an additional cost (`optionalCosts`, `optionalChoiceKey`). */
export function additionalCostChoiceId(id: string): string {
  return `addcost:${id}`;
}

/** The default binding name of the objects an additional cost paid. */
export function additionalCostBinding(id: string): string {
  return `additional:${id}`;
}

/** The additional costs a card definition prints. */
export function additionalCostsOf(def: CardDefinition): readonly AdditionalCostSpec[] {
  return def.additionalCosts ?? [];
}

/** Whether playing `def` has printed additional costs to choose or pay. */
export function hasAdditionalCosts(def: CardDefinition): boolean {
  return additionalCostsOf(def).length > 0;
}

function hasConditionalTargets(effect: Step | undefined): boolean {
  return effect !== undefined && targetSpecsOf(effect).some((spec) => spec.condition !== undefined);
}

/**
 * Whether playing `def` must choose its printed additional costs before its
 * targets: a target's filter reads `paidAdditional` (Conscription). Other
 * cards choose the additional costs after the targets, so the total the
 * optional `yesNo` pays includes the Deflect of the chosen targets.
 */
export function additionalBeforeTargets(def: CardDefinition): boolean {
  if (!hasAdditionalCosts(def)) return false;
  if (hasConditionalTargets(def.effect)) return true;
  return (def.abilities ?? []).some(
    (ability) =>
      (ability.kind === "triggered" || ability.kind === "activated") &&
      hasConditionalTargets(ability.effect),
  );
}

/** The additional cost ids the play of `item` paid (`payload.paidAdditional`). */
export function paidAdditionalOf(item: Pick<ChainItem, "payload"> | undefined): string[] {
  const value = item?.payload.paidAdditional;
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
}

type ChoiceMap = Record<string, Record<string, CardInstanceId[]>>;

function choiceMapOf(item: Pick<ChainItem, "payload">): ChoiceMap {
  const raw = item.payload.additionalChoices;
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: ChoiceMap = {};
  for (const [id, parts] of Object.entries(raw as Record<string, unknown>)) {
    if (parts === null || typeof parts !== "object" || Array.isArray(parts)) continue;
    const byPart: Record<string, CardInstanceId[]> = {};
    for (const [part, ids] of Object.entries(parts as Record<string, unknown>)) {
      if (!Array.isArray(ids)) continue;
      byPart[part] = ids
        .filter((value): value is string => typeof value === "string")
        .map(cardInstanceId);
    }
    out[id] = byPart;
  }
  return out;
}

type LocationMap = Record<string, Location[]>;

function locationMapOf(item: Pick<ChainItem, "payload">): LocationMap {
  const raw = item.payload.additionalCostLocations;
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: LocationMap = {};
  for (const [id, locations] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(locations)) continue;
    out[id] = locations.filter(
      (loc): loc is Location =>
        typeof loc === "object" &&
        loc !== null &&
        ((loc as Location).kind === "base" ||
          ((loc as Location).kind === "battlefield" &&
            typeof (loc as { id?: unknown }).id === "string")),
    );
  }
  return out;
}

type AnyMap = Record<string, number>;

function anyMapOf(item: Pick<ChainItem, "payload">): AnyMap {
  const raw = item.payload.additionalAny;
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: AnyMap = {};
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === "number" && Number.isInteger(value) && value >= 0) out[id] = value;
  }
  return out;
}

function anyAmountOf(item: Pick<ChainItem, "payload">, specId: string): number | undefined {
  const map = anyMapOf(item);
  return Object.hasOwn(map, specId) ? map[specId] : undefined;
}

/** The pool cost of a printed additional cost, adding the chosen `payAny` amount. */
function additionalPoolCost(
  cost: CostExpr,
  item: Pick<ChainItem, "payload">,
  specId: string,
): { energy: number; power: PowerSymbol[] } {
  const pool = poolCostOf(cost);
  const payAny = cost.payAny;
  if (payAny === undefined) return pool;
  const amount = anyAmountOf(item, specId) ?? 0;
  if (payAny.of === "energy") {
    return { energy: pool.energy + amount, power: pool.power };
  }
  return { energy: pool.energy, power: [...pool.power, ...Array<PowerSymbol>(amount).fill("A")] };
}

function locationsOfObjects(state: GameState, ids: readonly CardInstanceId[]): Location[] {
  const out: Location[] = [];
  for (const id of ids) {
    if (!Object.hasOwn(state.cards, id)) continue;
    const at = locationOf(state, id);
    if (at !== null) out.push(at);
  }
  return out;
}

/** Whether a printed additional cost applies now (`condition` holds). */
function specApplies(
  state: GameState,
  seat: Seat,
  source: CardInstanceId | null,
  defs: CardDefinitionMap,
  rules: EngineRules,
  spec: AdditionalCostSpec,
  paidAdditional: readonly string[],
): boolean {
  if (spec.condition === undefined) return true;
  return evaluateCondition(state, spec.condition, {
    ...evalCtxFor(state, seat, source, defs, rules),
    paidAdditional,
  });
}

/* ---------------------------------------------------------------- */
/*  The parts of a CostExpr                                         */
/* ---------------------------------------------------------------- */

export type ObjectCostKind =
  "discard" | "kill" | "exhaust" | "recycle" | "returnToHand" | "banish" | "spendBuff";

const OBJECT_KINDS = [
  "discard",
  "kill",
  "exhaust",
  "recycle",
  "returnToHand",
  "banish",
  "spendBuff",
] as const satisfies readonly ObjectCostKind[];

interface ObjectCostPart {
  readonly kind: ObjectCostKind;
  readonly count: ObjectCostCount;
  readonly filter: ObjectCost["filter"] | undefined;
}

function objectCostParts(cost: CostExpr): ObjectCostPart[] {
  const parts: ObjectCostPart[] = [];
  for (const kind of OBJECT_KINDS) {
    if (kind === "discard") {
      if (cost.discard !== undefined) {
        parts.push({ kind, count: cost.discard.count, filter: cost.discard.filter });
      }
      continue;
    }
    const spec = cost[kind];
    if (spec !== undefined) parts.push({ kind, count: spec.count ?? 1, filter: spec.filter });
  }
  return parts;
}

function poolCostOf(cost: CostExpr): { energy: number; power: PowerSymbol[] } {
  return { energy: cost.energy ?? 0, power: [...(cost.power ?? [])] };
}

/* ---------------------------------------------------------------- */
/*  Step 2: choosing the objects and the optional yes/no            */
/* ---------------------------------------------------------------- */

function evalCtxFor(
  state: GameState,
  seat: Seat,
  source: CardInstanceId | null,
  defs: CardDefinitionMap,
  rules: Pick<EngineRules, "effectProviders">,
): EvalContext {
  return { defs, rules, source, controller: seat, bindings: {}, paidAdditional: [] };
}

/** The objects a cost part may pay with now, in state order. */
function optionsOf(
  state: GameState,
  seat: Seat,
  source: CardInstanceId | null,
  defs: CardDefinitionMap,
  rules: EngineRules,
  part: ObjectCostPart,
  exclude: ReadonlySet<CardInstanceId>,
): CardInstanceId[] {
  const ctx = evalCtxFor(state, seat, source, defs, rules);
  if (part.kind === "discard") {
    const filter =
      part.filter === undefined
        ? { zone: "hand" as const }
        : { ...part.filter, zone: "hand" as const };
    return objectsMatching(state, filter, ctx).filter(
      (id) => state.players[seat].hand.includes(id) && !exclude.has(id),
    );
  }
  if (part.kind === "spendBuff") {
    const filter =
      part.filter === undefined
        ? { type: "unit" as const, controller: "friendly" as const }
        : part.filter;
    return objectsMatching(state, filter, ctx).filter(
      (id) => !exclude.has(id) && counterCount(state.cards[id]!, BUFF_COUNTER) > 0,
    );
  }
  const matching = objectsMatching(state, part.filter ?? {}, ctx);
  const onBoard = (id: CardInstanceId) => {
    const where = locateCard(state, id);
    return where?.zone === "base" || where?.zone === "battlefield";
  };
  if (part.kind === "exhaust") {
    return matching.filter((id) => {
      if (exclude.has(id) || state.cards[id]?.exhausted === true) return false;
      const where = locateCard(state, id);
      return (
        where?.zone === "base" || where?.zone === "battlefield" || where?.zone === "legendZone"
      );
    });
  }
  if (part.kind === "kill" || part.kind === "returnToHand") {
    return matching.filter((id) => !exclude.has(id) && onBoard(id));
  }
  return matching.filter((id) => !exclude.has(id));
}

function canSelectParts(
  state: GameState,
  seat: Seat,
  source: CardInstanceId | null,
  defs: CardDefinitionMap,
  rules: EngineRules,
  parts: readonly ObjectCostPart[],
): boolean {
  const used = new Set<CardInstanceId>();
  for (const part of parts) {
    const options = optionsOf(state, seat, source, defs, rules, part, used);
    if (part.count === "anyNumber") {
      if (options.length === 0) return false;
      continue;
    }
    if (options.length < part.count) return false;
    for (const id of options.slice(0, part.count)) used.add(id);
  }
  return true;
}

/** The [min, max] objects a part chooses: fixed count, or 0 to all matching for "any number". */
function partRange(part: ObjectCostPart, available: number): { min: number; max: number } {
  if (part.count === "anyNumber") return { min: 0, max: available };
  return { min: part.count, max: part.count };
}

function cloneItem(
  item: Draft<ChainItem>,
  optionalCosts: readonly string[],
  paidAdditional: readonly string[],
  choices: ChoiceMap,
): ChainItem {
  const copy = JSON.parse(JSON.stringify(item)) as ChainItem;
  return {
    ...copy,
    payload: {
      ...copy.payload,
      optionalCosts: [...optionalCosts],
      paidAdditional: [...paidAdditional],
      additionalChoices: choices,
    },
  };
}

function syncPaid(item: Draft<ChainItem>, paidIds: readonly string[]): void {
  item.payload = { ...item.payload, paidAdditional: [...paidIds] };
  if (item.frame === undefined) {
    item.frame = frameOfItem(item as ChainItem) as Draft<ExecutorFrame>;
  }
  item.frame.paidAdditional = [...paidIds];
}

/**
 * Step 2 (355.1.a, 356.2): the printed additional costs of `def`, in order.
 * Mandatory costs reject when their non-pool part cannot be paid (203.3);
 * optional ones are offered as a `yesNo` only when every part can be paid and
 * the total (with this choice) can be paid from the pool and runes. Object
 * costs pick their objects before the `yesNo`, so the total the "yes" pays is
 * the real one.
 */
export function chooseAdditionalCosts(def: CardDefinition, baseCost: Cost): ChooseHook {
  return (draft, item, env) => {
    if (item.kind !== "card" || item.sourceId === undefined) return;
    const specs = additionalCostsOf(def);
    if (specs.length === 0) return;
    const { rules, choose } = env;
    if (!rules || !choose) {
      throw new InternalEngineError("chooseAdditionalCosts needs the rules and a chooser");
    }
    const state = draft as GameState;
    const seat = item.controller;
    const optionalIds = optionalCostsOf(item);
    const paidIds = paidAdditionalOf(item);
    const choices = choiceMapOf(item);
    const locations = locationMapOf(item);

    const select = (
      spec: AdditionalCostSpec,
      parts: readonly ObjectCostPart[],
      firstOptions?: readonly CardInstanceId[],
    ): "done" | "waiting" => {
      const used = new Set<CardInstanceId>();
      const specChoices: Record<string, CardInstanceId[]> = { ...(choices[spec.id] ?? {}) };
      for (const [index, part] of parts.entries()) {
        const options =
          index === 0 && firstOptions !== undefined
            ? [...firstOptions]
            : optionsOf(state, seat, item.sourceId ?? null, env.defs, rules, part, used);
        const key = `addcost:${spec.id}:${part.kind}`;
        const { min, max } = partRange(part, options.length);
        const chosen = choose(key, seat, {
          kind: "chooseObjects",
          options,
          min,
          max,
          action: part.kind,
        });
        if (chosen === undefined) return "waiting";
        const picked = (chosen as string[]).map(cardInstanceId);
        specChoices[part.kind] = picked;
        for (const id of picked) used.add(id);
        choices[spec.id] = specChoices;
        const allKinds = Object.values(specChoices).flat();
        locations[spec.id] = locationsOfObjects(state, allKinds);
        item.payload = {
          ...item.payload,
          additionalChoices: { ...choices },
          additionalCostLocations: { ...locations },
        };
      }
      return "done";
    };

    for (const spec of specs) {
      if (!specApplies(state, seat, item.sourceId ?? null, env.defs, rules, spec, paidIds)) {
        continue;
      }
      if (spec.cost.payAny !== undefined) {
        const key = `addcost:${spec.id}:any`;
        let amount = anyAmountOf(item as ChainItem, spec.id);
        if (amount === undefined) {
          const affordable = (n: number): boolean => {
            const anyMap = { ...anyMapOf(item as ChainItem), [spec.id]: n };
            const cloned = cloneItem(
              item,
              [...optionalCostsOf(item as ChainItem)],
              [...paidAdditionalOf(item as ChainItem), spec.id],
              choiceMapOf(item as ChainItem),
            );
            const candidate: ChainItem = {
              ...cloned,
              payload: { ...cloned.payload, additionalAny: anyMap },
            };
            const total = totalCostOf(state, candidate, baseCost, rules.finalization, env);
            return (
              decisionPayment(
                state,
                seat,
                total,
                env.defs,
                def.domains,
                rules,
                spendContext(state, { kind: "playCard", cardType: def.type }),
              ) !== null
            );
          };
          let max = 0;
          for (let n = 1; n <= 64; n += 1) {
            if (!affordable(n)) break;
            max = n;
          }
          const chosen = choose(key, seat, { kind: "chooseNumber", min: 0, max });
          if (chosen === undefined) return;
          amount = chosen as number;
          if (
            typeof amount !== "number" ||
            !Number.isInteger(amount) ||
            amount < 0 ||
            amount > max
          ) {
            throw new InternalEngineError("additional cost payAny answers a number in range");
          }
          const current = anyMapOf(item as ChainItem);
          item.payload = {
            ...item.payload,
            additionalAny: { ...current, [spec.id]: amount },
          };
        }
        if (!paidIds.includes(spec.id)) paidIds.push(spec.id);
        syncPaid(item, paidIds);
        continue;
      }
      const parts = objectCostParts(spec.cost);
      const xp = spec.cost.spendXp ?? 0;
      const canPaid =
        canSelectParts(state, seat, item.sourceId ?? null, env.defs, rules, parts) &&
        (xp === 0 || canSpendXp(state, seat, xp));
      if (!spec.optional) {
        if (!canPaid) {
          env.reject(
            "cannot_pay_cost",
            `${def.name}'s additional cost "${spec.id}" cannot be paid (203.3)`,
          );
        }
        if (select(spec, parts) === "waiting") return;
        if (!paidIds.includes(spec.id)) paidIds.push(spec.id);
        syncPaid(item, paidIds);
        continue;
      }
      const choiceId = additionalCostChoiceId(spec.id);
      if (paidIds.includes(spec.id)) continue;
      // A cost that cannot be paid is not offered (no question, no object choice).
      if (!canPaid) continue;
      const pool = poolCostOf(spec.cost);
      const affectsPool =
        pool.energy > 0 ||
        pool.power.length > 0 ||
        (spec.paid ?? []).some(
          (modifier) => modifier.ignore !== undefined || modifier.discount !== undefined,
        );
      if (!affectsPool) {
        // A cost paid outside the pool that changes nothing of its total (XP,
        // discarding, exhausting…): "no" leaves the normal payment of the play
        // (its `payWith`, after the targets) as it is.
        const before = { ...(choices[spec.id] ?? {}) };
        const beforeLocations = [...(locations[spec.id] ?? [])];
        if (select(spec, parts) === "waiting") return;
        const yes = choose(optionalChoiceKey(choiceId), seat, {
          kind: "yesNo",
          yesViable: true,
        });
        if (yes === undefined) return;
        if (yes !== true) {
          if (Object.keys(before).length === 0) delete choices[spec.id];
          else choices[spec.id] = before;
          if (beforeLocations.length === 0) delete locations[spec.id];
          else locations[spec.id] = beforeLocations;
          item.payload = {
            ...item.payload,
            additionalChoices: { ...choices },
            additionalCostLocations: { ...locations },
          };
          continue;
        }
        paidIds.push(spec.id);
        syncPaid(item, paidIds);
        continue;
      }
      const hasFromPaid = (spec.paid ?? []).some(
        (modifier) => modifier.discount?.fromPaid !== undefined,
      );
      const hasPerPaid = (spec.paid ?? []).some(
        (modifier) => modifier.discount?.perPaid !== undefined,
      );
      const dependsOnPaid = hasFromPaid || hasPerPaid;
      const single = parts.length === 1 && parts[0]!.count === 1 ? parts[0]! : undefined;
      const candidateWith = (tentative: ChoiceMap) =>
        cloneItem(item, [...optionalIds, choiceId], [...paidIds, spec.id], tentative);
      const affordable = (total: Cost) =>
        decisionPayment(
          state,
          seat,
          total,
          env.defs,
          def.domains,
          rules,
          spendContext(state, { kind: "playCard", cardType: def.type }),
        ) !== null;
      const affordableTotal = (tentative: ChoiceMap): Cost | null => {
        const candidate = candidateWith(tentative);
        return tryOptionalAdditionalComponents(
          candidate,
          undecidedOptionalAdditionalComponentKeys(
            state,
            candidate,
            env.defs,
            rules.effectProviders,
          ),
          (trying) => {
            const next = totalCostOf(state, trying, baseCost, rules.finalization, env);
            return affordable(next) ? next : null;
          },
        );
      };
      let firstOptions: CardInstanceId[] | undefined;
      if (single !== undefined && hasFromPaid) {
        // Which paid objects make the total payable depends on their printed
        // cost (Atakhan): only offer the ones the player can actually pay.
        firstOptions = optionsOf(
          state,
          seat,
          item.sourceId ?? null,
          env.defs,
          rules,
          single,
          new Set(),
        ).filter(
          (candidate) =>
            affordableTotal({ ...choices, [spec.id]: { [single.kind]: [candidate] } }) !== null,
        );
        if (firstOptions.length === 0) continue;
      } else if (!dependsOnPaid) {
        // Viability before the object choices: the most the total can be (no
        // `fromPaid` / `perPaid` discount yet). A paid modifier only ignores or discounts.
        if (affordableTotal(choices) === null) continue;
      }
      const before = { ...(choices[spec.id] ?? {}) };
      const beforeLocations = [...(locations[spec.id] ?? [])];
      const earlierAwaits = env.hasAwaitingChoice?.() === true;
      if (select(spec, parts, firstOptions) === "waiting") {
        // An earlier choice awaits: this cost's yes/no is still undecided and
        // the total may change; the caller tests the completions (358.5).
        if (earlierAwaits) env.markPendingCostChoice?.();
        return;
      }
      const total = affordableTotal(choices);
      if (total === null) {
        if (Object.keys(before).length === 0) delete choices[spec.id];
        else choices[spec.id] = before;
        if (beforeLocations.length === 0) delete locations[spec.id];
        else locations[spec.id] = beforeLocations;
        item.payload = {
          ...item.payload,
          additionalChoices: { ...choices },
          additionalCostLocations: { ...locations },
        };
        continue;
      }
      // Mark it paid while asking: the trial run continues through the total
      // and payment (a `fromPaid` discount makes the play affordable only after
      // this yes, e.g. Atakhan). A "no" restores the item.
      const answeringEarlier = env.hasAwaitingChoice?.() === true;
      optionalIds.push(choiceId);
      paidIds.push(spec.id);
      item.payload = { ...item.payload, optionalCosts: [...optionalIds] };
      syncPaid(item, paidIds);
      const yes = choose(optionalChoiceKey(choiceId), seat, {
        kind: "yesNo",
        yesViable: true,
        pays: {
          cost: total,
          domains: def.domains,
          use: { kind: "playCard" as const, cardType: def.type },
        },
      });
      if (yes === undefined) {
        // An earlier choice awaits: undo the trial payment marker and let the
        // caller test the completions before asking anything (358.5, #1539).
        if (answeringEarlier) env.markPendingCostChoice?.();
        optionalIds.pop();
        paidIds.pop();
        if (Object.keys(before).length === 0) delete choices[spec.id];
        else choices[spec.id] = before;
        if (beforeLocations.length === 0) delete locations[spec.id];
        else locations[spec.id] = beforeLocations;
        item.payload = {
          ...item.payload,
          optionalCosts: [...optionalIds],
          additionalChoices: { ...choices },
          additionalCostLocations: { ...locations },
        };
        syncPaid(item, paidIds);
        return;
      }
      if (yes !== true) {
        optionalIds.pop();
        paidIds.pop();
        if (Object.keys(before).length === 0) delete choices[spec.id];
        else choices[spec.id] = before;
        if (beforeLocations.length === 0) delete locations[spec.id];
        else locations[spec.id] = beforeLocations;
        item.payload = {
          ...item.payload,
          optionalCosts: [...optionalIds],
          additionalChoices: { ...choices },
          additionalCostLocations: { ...locations },
        };
        syncPaid(item, paidIds);
        continue;
      }
    }
  };
}

/* ---------------------------------------------------------------- */
/*  Step 3: the cost modifiers (356.1.b / 356.2 / 356.4)            */
/* ---------------------------------------------------------------- */

function paidObjects(item: ChainItem, spec: AdditionalCostSpec): CardInstanceId[] {
  const parts = choiceMapOf(item)[spec.id];
  if (parts === undefined) return [];
  return Object.values(parts).flat();
}

function paidAttribute(
  state: GameState,
  defs: CardDefinitionMap,
  item: ChainItem,
  spec: AdditionalCostSpec,
  attribute: "energy" | "power",
): number {
  let sum = 0;
  for (const id of paidObjects(item, spec)) {
    const card = Object.hasOwn(state.cards, id) ? state.cards[id] : undefined;
    const def =
      card === undefined || !Object.hasOwn(defs, card.defId) ? undefined : defs[card.defId];
    if (def === undefined) continue;
    sum += attribute === "energy" ? def.energyCost : def.powerCost.length;
  }
  return sum;
}

/**
 * The cost modifiers of a card's printed additional costs: its Energy/Power
 * part as an `additional` modifier at 356.2, and the `paid` modifiers of the
 * ones it paid (ignore at 356.1.b, discounts at 356.4). Fees of `costs.ts`.
 */
export function additionalCostEffects(
  state: GameState,
  item: ChainItem,
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[] = EFFECT_PROVIDERS,
): ContinuousEffect[] {
  if (item.kind !== "card" || item.sourceId === undefined) return [];
  const card = Object.hasOwn(state.cards, item.sourceId) ? state.cards[item.sourceId] : undefined;
  if (card === undefined || !Object.hasOwn(defs, card.defId)) return [];
  const def = defs[card.defId]!;
  const specs = additionalCostsOf(def);
  if (specs.length === 0) return [];
  const source = item.sourceId;
  const optional = optionalCostsOf(item);
  const paid = paidAdditionalOf(item);
  const out: ContinuousEffect[] = [];
  for (const spec of specs) {
    if (
      spec.condition !== undefined &&
      !evaluateCondition(state, spec.condition, {
        ...evalCtxFor(state, item.controller, source, defs, { effectProviders: providers }),
        paidAdditional: paid,
      })
    ) {
      continue;
    }
    const pool = additionalPoolCost(spec.cost, item, spec.id);
    if (pool.energy > 0 || pool.power.length > 0) {
      out.push({
        id: additionalCostChoiceId(spec.id),
        timestamp: 0,
        sourceId: source,
        target: source,
        layer: null,
        duration: "thisTurn",
        op: { kind: "modifyCost", additional: { cost: pool, optional: spec.optional === true } },
      });
    }
    const isPaid =
      paid.includes(spec.id) ||
      (spec.optional === true && optional.includes(additionalCostChoiceId(spec.id)));
    if (!isPaid) continue;
    (spec.paid ?? []).forEach((modifier, index) => {
      const id = `${additionalCostChoiceId(spec.id)}:paid:${index}`;
      if (modifier.ignore !== undefined) {
        out.push({
          id,
          timestamp: 0,
          sourceId: source,
          target: source,
          layer: null,
          duration: "thisTurn",
          op: { kind: "modifyCost", ignore: modifier.ignore },
        });
      }
      const discount = modifier.discount;
      if (discount === undefined) return;
      const amount =
        discount.amount ??
        (discount.fromPaid !== undefined
          ? paidAttribute(state, defs, item, spec, discount.fromPaid)
          : discount.perPaid !== undefined
            ? discount.perPaid * paidObjects(item, spec).length
            : 0);
      if (amount <= 0) return;
      out.push({
        id,
        timestamp: 0,
        sourceId: source,
        target: source,
        layer: null,
        duration: "thisTurn",
        op: {
          kind: "modifyCost",
          discount: {
            ...(discount.component === undefined ? {} : { component: discount.component }),
            amount,
          },
        },
      });
    });
  }
  return out;
}

/* ---------------------------------------------------------------- */
/*  Step 4: paying the non-pool parts                               */
/* ---------------------------------------------------------------- */

function idsFrom(
  payload: Record<string, unknown>,
  specId: string,
  kind: ObjectCostKind,
): CardInstanceId[] {
  const choices = payload.additionalChoices;
  if (choices === null || typeof choices !== "object" || Array.isArray(choices)) return [];
  const parts = (choices as Record<string, unknown>)[specId];
  if (parts === null || typeof parts !== "object" || Array.isArray(parts)) return [];
  const raw = (parts as Record<string, unknown>)[kind];
  return Array.isArray(raw)
    ? raw.filter((value): value is string => typeof value === "string").map(cardInstanceId)
    : [];
}

/**
 * Step 4 (357.2, 403.5): pays the non-pool parts of the additional costs in
 * `payload.paidAdditional` (the ones the player paid for). The Energy and
 * Power are in the total already. Binds the paid objects in the frame.
 */
export function payAdditionalCosts(
  draft: Draft<GameState>,
  item: Draft<ChainItem>,
  seat: Seat,
  env: { defs: CardDefinitionMap; rules: EngineRules },
  reject: Reject,
): GameEvent[] {
  if (item.kind !== "card" || item.sourceId === undefined) return [];
  const card = draft.cards[item.sourceId];
  const def = card === undefined ? undefined : env.defs[card.defId];
  if (def === undefined) return [];
  const paid = paidAdditionalOf(item);
  const specs = additionalCostsOf(def).filter((spec) => paid.includes(spec.id));
  if (specs.length === 0) return [];
  const events: GameEvent[] = [];
  for (const spec of specs) {
    const parts = objectCostParts(spec.cost);
    const paidObjects: CardInstanceId[] = [];
    for (const part of parts) {
      const ids = idsFrom(item.payload, spec.id, part.kind);
      if (part.count !== "anyNumber" && ids.length !== part.count) {
        return reject(
          "cannot_pay_cost",
          `The additional cost "${spec.id}" chose no objects to pay with (203.3)`,
        );
      }
      if (part.kind === "discard") {
        const zone = trashZoneFor(draft as GameState, env.defs, env.rules.effectProviders, seat);
        const moved: CardInstanceId[] = [];
        for (const id of ids) {
          if (!draft.players[seat].hand.includes(id)) {
            return reject("cannot_pay_cost", `The card to discard is not in hand (203.3)`);
          }
          moved.push(moveCard(draft, id, { zone, seat }));
        }
        events.push({ kind: "discarded", seat, cards: moved, random: false });
        paidObjects.push(...moved);
      } else if (part.kind === "kill") {
        for (const id of ids) {
          if (locateCard(draft as GameState, id) === null) {
            return reject(
              "cannot_pay_cost",
              `The object to kill is no longer on the board (203.3)`,
            );
          }
        }
        const executed = killUnits(
          draft,
          ids,
          {
            cause: "instruction",
            attributedTo: item.sourceId ?? null,
            rules: env.rules,
            defs: env.defs,
          },
          events,
        );
        paidObjects.push(
          ...executed.filter(({ event }) => event.kind === "kill").flatMap(({ cards }) => cards),
        );
        markCleanup(draft, "boardChange");
      } else if (part.kind === "exhaust") {
        for (const id of ids) {
          const card = draft.cards[id];
          if (card === undefined) {
            return reject("cannot_pay_cost", `The object to exhaust does not exist (203.3)`);
          }
          if (card.exhausted) {
            return reject("cannot_pay_cost", `The object to exhaust is already exhausted (203.3)`);
          }
          draft.cards[id]!.exhausted = true;
          events.push({ kind: "exhausted", card: id, by: seat });
          paidObjects.push(id);
        }
        markCleanup(draft, "statusChange");
      } else if (part.kind === "recycle") {
        const byOwner = new Map<Seat, CardInstanceId[]>();
        for (const id of ids) {
          const card = draft.cards[id];
          if (card === undefined) {
            return reject("cannot_pay_cost", `The object to recycle does not exist (203.3)`);
          }
          const list = byOwner.get(card.owner) ?? [];
          list.push(id);
          byOwner.set(card.owner, list);
        }
        for (const [owner, owned] of byOwner) {
          const moved = recycleInOrder(draft, owner, owned, env.defs, events);
          events.push(recycledEvent(draft, owner, moved));
          paidObjects.push(...moved);
        }
        markCleanup(draft, "boardChange");
      } else if (part.kind === "returnToHand") {
        for (const id of ids) {
          const card = draft.cards[id];
          if (card === undefined) {
            return reject("cannot_pay_cost", `The object to return does not exist (203.3)`);
          }
          const owner = card.owner;
          const moved = moveCard(
            draft,
            id,
            { zone: "hand", seat: owner },
            {
              events,
              onArrival: (handId) =>
                events.push({ kind: "returnedToHand", card: id, owner, handId }),
            },
          );
          paidObjects.push(moved);
        }
        markCleanup(draft, "boardChange");
      } else if (part.kind === "banish") {
        for (const id of ids) {
          const card = draft.cards[id];
          if (card === undefined) {
            return reject("cannot_pay_cost", `The object to banish does not exist (203.3)`);
          }
          const owner = card.owner;
          moveCard(
            draft,
            id,
            { zone: "banishment", seat: owner },
            {
              events,
              onArrival: (banishedId) =>
                events.push({ kind: "banished", card: id, owner, banishedId, by: seat }),
            },
          );
          paidObjects.push(id);
        }
      } else {
        for (const id of ids) {
          const card = draft.cards[id];
          if (card === undefined || counterCount(card, BUFF_COUNTER) === 0) {
            return reject("cannot_pay_cost", `The unit to spend a buff from has no buff (203.3)`);
          }
          const next = counterCount(card, BUFF_COUNTER) - 1;
          const counters = { ...card.counters };
          if (next === 0) delete counters[BUFF_COUNTER];
          else counters[BUFF_COUNTER] = next;
          if (Object.keys(counters).length === 0) delete draft.cards[id]!.counters;
          else draft.cards[id]!.counters = counters;
          events.push({
            kind: "countersChanged",
            card: id,
            counter: BUFF_COUNTER,
            added: -1,
            spent: true,
            by: seat,
          });
          paidObjects.push(id);
        }
        markCleanup(draft, "effectsChanged");
      }
    }
    const xp = spec.cost.spendXp ?? 0;
    if (xp > 0) {
      if (!canSpendXp(draft as GameState, seat, xp)) {
        return reject("cannot_pay_cost", `Not enough XP to pay the additional cost (203.3)`);
      }
      draft.players[seat].xp = (draft.players[seat].xp ?? 0) - xp;
      events.push({ kind: "xpChanged", seat, amount: -xp });
    }
    const payAny = spec.cost.payAny;
    if (paidObjects.length > 0 || payAny !== undefined) {
      if (item.frame === undefined) {
        item.frame = frameOfItem(item as ChainItem) as Draft<ExecutorFrame>;
      }
      const bindings = item.frame.bindings as Record<string, CardInstanceId[] | number>;
      if (paidObjects.length > 0) {
        bindings[spec.bind ?? additionalCostBinding(spec.id)] = [...paidObjects];
      }
      if (payAny !== undefined) {
        bindings[spec.bind ?? payAny.bind] = anyAmountOf(item as ChainItem, spec.id) ?? 0;
      }
    }
  }
  return events;
}
