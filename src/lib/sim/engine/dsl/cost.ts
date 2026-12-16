/**
 * A cost (201–206): the base cost of an activated ability (204.1), an
 * additional cost (204.2) or a cost inside an instruction (204.3, `payToDo`).
 * Every listed part must be paid; an empty cost is free.
 */

import type { CardInstanceId, GameState, PowerSymbol, Seat } from "../types";
import type { Condition } from "./condition";
import { objectsMatching, type EvalContext } from "./evaluate";
import type { ObjectFilter } from "./filter";

export interface CostExpr {
  readonly energy?: number;
  readonly power?: readonly PowerSymbol[];
  /** Exhaust the source (:rb_exhaust:). */
  readonly exhaustSelf?: true;
  readonly recycleSelf?: true;
  /** Banish the source (:rb_banish:): "Banish this: …". */
  readonly banishSelf?: true;
  readonly killSelf?: true;
  /** Disempower the source ("Disempower this/me"): it must be Empowered. */
  readonly disempowerSelf?: true;
  readonly spendXp?: number;
  /** Discard cards from hand. */
  readonly discard?: { readonly count: number; readonly filter?: ObjectFilter };
  /** Recycle cards from the payer's trash to their owner's deck (417). */
  readonly recycleFromTrash?: { readonly count: number; readonly filter?: ObjectFilter };
  /**
   * "Pay any amount of energy/power": the amount paid is bound under `bind`
   * for the effect to read.
   */
  readonly payAny?: { readonly of: "energy" | "power"; readonly bind: string };
  /** Kill objects matching `filter` (a friendly unit, a gear, a legend…). */
  readonly kill?: ObjectCost;
  /** Exhaust objects matching `filter`. */
  readonly exhaust?: ObjectCost;
  /** Recycle objects matching `filter` to their owner's deck (417). */
  readonly recycle?: ObjectCost;
  /** Return objects matching `filter` to their owner's hand. */
  readonly returnToHand?: ObjectCost;
  /** Banish objects matching `filter` to their owner's Banishment. */
  readonly banish?: ObjectCost;
  /** Spend one buff counter (701) from each chosen unit matching `filter`. */
  readonly spendBuff?: ObjectCost;
}

/** How many objects an object cost pays: a fixed count or any number (0 allowed, chosen). */
export type ObjectCostCount = number | "anyNumber";

/** An object cost part of `CostExpr` (kill, exhaust, recycle, return, spend a buff). */
export interface ObjectCost {
  /** How many objects it pays; 1 by default; `"anyNumber"` lets the payer choose any number. */
  readonly count?: ObjectCostCount;
  readonly filter: ObjectFilter;
}

/**
 * A printed additional cost of a card (204.2, 356.2), beyond the keyword ones
 * (Accelerate, Repeat, Show Off): mandatory or optional (one `yesNo`), paid
 * with Energy/Power, cards, units, gears, legends, XP or buffs.
 */
export interface AdditionalCostSpec {
  /** Stable inside the script; identifies it in `paidAdditional` and bindings. */
  readonly id: string;
  /** 356.2.b: the player chooses whether to pay it (`yesNo`); otherwise mandatory. */
  readonly optional?: true;
  /** The game condition for this cost to exist ("If you've played a spell this turn"). */
  readonly condition?: Condition;
  readonly cost: CostExpr;
  /** Name the objects it paid are bound to in the play's frame, for its effect. */
  readonly bind?: string;
  /**
   * 356.1.b / 356.4: modifications to the total cost that apply when this
   * additional cost is paid ("if you do, I cost [2] less", "ignore this cost").
   */
  readonly paid?: readonly AdditionalCostModifier[];
}

/**
 * A cost modification that depends on a printed additional cost being paid.
 * `discount.fromPaid` reads the paid objects' printed Energy or Power cost
 * (Atakhan: "1 less for each Energy it costs and [order] less for each Power").
 */
export interface AdditionalCostModifier {
  readonly ignore?: {
    readonly energy?: true;
    readonly power?: true;
    readonly all?: true;
  };
  readonly discount?: {
    readonly component?: "energy" | "power";
    readonly amount?: number;
    readonly fromPaid?: "energy" | "power";
    /** "cost [X] less for each object paid this way": the amount is paid objects × this value. */
    readonly perPaid?: number;
  };
}

/** The frame binding where a cost's chosen buffed object (if any) is recorded. */
export const COST_SPEND_BUFF_BINDING = "cost:spendBuff";

/**
 * The objects that can pay `cost.spendBuff` now: matching its filter, on the
 * board and carrying at least one Buff counter (427, 701, 745).
 */
export function spendBuffChoices(
  state: GameState,
  cost: CostExpr,
  payer: Seat,
  evalCtx: EvalContext,
): CardInstanceId[] {
  const spec = cost.spendBuff;
  if (spec === undefined) return [];
  const filter = spec.filter ?? { type: "unit", controller: "friendly" };
  return objectsMatching(state, filter, { ...evalCtx, controller: payer }).filter(
    (id) => (state.cards[id]?.counters?.buff ?? 0) > 0,
  );
}
