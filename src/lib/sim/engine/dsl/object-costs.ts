/**
 * Object parts of a cost (203, 204): kill, exhaust, recycle, return to hand
 * and spend a Buff. They are offered by the cost payer so an activated
 * ability's base cost and a triggered ability's cost can use them, not only
 * the printed additional costs of a card (`additional-costs.ts`).
 *
 * The objects chosen in step 2 are recorded in the item's frame under
 * `cost:<kind>` (`objectCostBinding`). When a cost is paid without that
 * choice (a trigger's cost, an instruction's `payToDo`), the first matching
 * objects pay it.
 */

import type { Draft } from "immer";
import { markCleanup } from "../cleanup";
import { killUnits, isOnBoard } from "../damage";
import { recycleInOrder } from "../deck";
import { InternalEngineError } from "../errors";
import type { CardInstanceId, GameState, Seat } from "../types";
import { locateCard, moveCard } from "../zones";
import type { CostExpr, ObjectCost, ObjectCostCount } from "./cost";
import { objectsMatching, type EvalContext } from "./evaluate";
import type { CostPayer, StepEnv } from "./interpreter";

export const OBJECT_COST_KINDS = [
  "kill",
  "exhaust",
  "recycle",
  "returnToHand",
  "banish",
  "spendBuff",
] as const;

export type CostObjectKind = (typeof OBJECT_COST_KINDS)[number];

export interface ObjectCostPart {
  readonly kind: CostObjectKind;
  readonly count: ObjectCostCount;
  readonly filter: ObjectCost["filter"];
}

/** The frame binding under which the chosen objects of a cost part are kept. */
export function objectCostBinding(kind: CostObjectKind): string {
  return `cost:${kind}`;
}

/** The choice key of the objects a cost part pays with. */
export function objectCostChoiceKey(kind: CostObjectKind): string {
  return `cost:${kind}`;
}

/** Every object cost part of `cost`, in a fixed order. */
export function objectCostParts(cost: CostExpr): ObjectCostPart[] {
  return OBJECT_COST_KINDS.flatMap((kind) => {
    const spec = cost[kind];
    return spec === undefined ? [] : [{ kind, count: spec.count ?? 1, filter: spec.filter }];
  });
}

function buffed(state: GameState, id: CardInstanceId): boolean {
  return (state.cards[id]?.counters?.buff ?? 0) > 0;
}

/** The objects `part` can pay with now, in state order. */
export function objectCostOptions(
  state: GameState,
  part: ObjectCostPart,
  payer: Seat,
  ctx: EvalContext,
): CardInstanceId[] {
  const evalCtx: EvalContext = { ...ctx, controller: payer };
  const matching = objectsMatching(state, part.filter, evalCtx);
  switch (part.kind) {
    case "kill":
      return matching.filter((id) => isOnBoard(state, id));
    case "exhaust":
      return matching.filter((id) => {
        if (state.cards[id]?.exhausted === true) return false;
        const where = locateCard(state, id);
        return (
          where?.zone === "base" || where?.zone === "battlefield" || where?.zone === "legendZone"
        );
      });
    case "spendBuff":
      return matching.filter((id) => buffed(state, id));
    case "recycle":
    case "returnToHand":
    case "banish":
      return matching;
  }
}

function partCount(part: ObjectCostPart, options: readonly CardInstanceId[]): number {
  return part.count === "anyNumber" ? options.length : part.count;
}

function chosenIds(
  env: StepEnv,
  part: ObjectCostPart,
  options: readonly CardInstanceId[],
): CardInstanceId[] {
  const count = partCount(part, options);
  const bound = env.frame.bindings[objectCostBinding(part.kind)];
  if (Array.isArray(bound)) {
    const chosen = bound.filter((id) => options.includes(id));
    if (part.count === "anyNumber") return chosen.slice(0, count);
    if (chosen.length >= count) return chosen.slice(0, count);
    return [];
  }
  return options.slice(0, count);
}

function payPart(
  draft: Draft<GameState>,
  part: ObjectCostPart,
  ids: readonly CardInstanceId[],
  payer: Seat,
  env: StepEnv,
): void {
  const events = env.ctx.events;
  switch (part.kind) {
    case "kill": {
      killUnits(
        draft,
        ids,
        {
          cause: "instruction",
          attributedTo: env.frame.source,
          attributedBy: env.frame.controller,
          ...(env.frame.sourceType === undefined
            ? {}
            : { attributedSourceType: env.frame.sourceType }),
          rules: env.ctx.rules,
          defs: env.ctx.defs,
        },
        events,
      );
      markCleanup(draft, "boardChange");
      return;
    }
    case "exhaust": {
      for (const id of ids) {
        draft.cards[id]!.exhausted = true;
        events.push({ kind: "exhausted", card: id, by: payer });
      }
      markCleanup(draft, "statusChange");
      return;
    }
    case "recycle": {
      const byOwner = new Map<Seat, CardInstanceId[]>();
      for (const id of ids) {
        const card = draft.cards[id]!;
        const list = byOwner.get(card.owner) ?? [];
        list.push(id);
        byOwner.set(card.owner, list);
      }
      for (const [owner, owned] of byOwner) {
        const moved = recycleInOrder(draft, owner, owned, env.ctx.defs, events);
        events.push({ kind: "recycled", seat: owner, count: moved.length });
      }
      markCleanup(draft, "boardChange");
      return;
    }
    case "returnToHand": {
      for (const id of ids) {
        const owner = draft.cards[id]!.owner;
        moveCard(
          draft,
          id,
          { zone: "hand", seat: owner },
          {
            events,
            onArrival: (handId) => events.push({ kind: "returnedToHand", card: id, owner, handId }),
          },
        );
      }
      markCleanup(draft, "boardChange");
      return;
    }
    case "banish": {
      for (const id of ids) {
        const owner = draft.cards[id]!.owner;
        const where = locateCard(draft as GameState, id);
        moveCard(
          draft,
          id,
          { zone: "banishment", seat: owner },
          {
            events,
            onArrival: (banishedId) =>
              events.push({ kind: "banished", card: id, owner, banishedId, by: payer }),
          },
        );
        if (where?.zone === "base" || where?.zone === "battlefield") {
          markCleanup(draft, "boardChange");
        }
      }
      return;
    }
    case "spendBuff": {
      for (const id of ids) {
        const card = draft.cards[id]!;
        const next = (card.counters?.buff ?? 0) - 1;
        if (next < 0) throw new InternalEngineError(`${id} has no buff to spend (703)`);
        const counters = { ...card.counters };
        if (next === 0) delete counters.buff;
        else counters.buff = next;
        if (Object.keys(counters).length === 0) delete card.counters;
        else card.counters = counters;
        events.push({
          kind: "countersChanged",
          card: id,
          counter: "buff",
          added: -1,
          spent: true,
          by: payer,
        });
      }
      markCleanup(draft, "effectsChanged");
    }
  }
}

function rest(cost: CostExpr): CostExpr {
  return Object.fromEntries(
    Object.entries(cost).filter(([key]) => !(OBJECT_COST_KINDS as readonly string[]).includes(key)),
  ) as CostExpr;
}

/**
 * `base` that also pays the object parts of a cost (kill, exhaust, recycle,
 * return to hand, spend a Buff). The objects chosen in step 2 are read from
 * the frame; without them the first matching ones pay.
 */
export function withObjectCosts(base: CostPayer): CostPayer {
  return Object.freeze<CostPayer>({
    canPay: (state, cost, payer, env) => {
      for (const part of objectCostParts(cost)) {
        const options = objectCostOptions(state, part, payer, env.evalCtx);
        if (part.count !== "anyNumber" && chosenIds(env, part, options).length < part.count) {
          return false;
        }
      }
      return base.canPay(state, rest(cost), payer, env);
    },
    pay: (draft, cost, payer, env) => {
      for (const part of objectCostParts(cost)) {
        const options = objectCostOptions(draft as GameState, part, payer, env.evalCtx);
        const ids = chosenIds(env, part, options);
        if (part.count !== "anyNumber" && ids.length < part.count) {
          throw new InternalEngineError(`${payer} cannot pay the ${part.kind} cost (203.3)`);
        }
        payPart(draft, part, ids, payer, env);
      }
      return base.pay(draft, rest(cost), payer, env);
    },
    ...(base.maxAny ? { maxAny: base.maxAny.bind(base) } : {}),
  });
}
