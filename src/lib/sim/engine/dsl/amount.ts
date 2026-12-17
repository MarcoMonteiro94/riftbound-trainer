/**
 * How many: a number, "up to N", "any number", the size of a set a previous
 * step bound (`{ bound }`), how many objects match a filter (`{ countOf }`,
 * "deal 1 for each friendly unit here"), the highest Might among the units a
 * filter names (`{ highestMightOf }`, "reduced by the highest Might among
 * units you control"), or how many cards a player has played this turn
 * (`{ playedThisTurn }`, 812.1.c), or an attribute of an object the effect
 * names: its Might, cost, marked damage, Assault, counters, a player's points,
 * the distinct tags among a set of objects or the excess damage of an event.
 */

import type { TurnCounterEvent } from "./condition";
import type { ObjectFilter } from "./filter";

/** A reference to a value a previous step bound with `bind: name`. */
export interface BoundRef {
  readonly bound: string;
}

/** An object an amount reads: the source itself or a bound object. */
export type ObjectValueRef = "self" | BoundRef;

/** The numeric attributes an amount or condition may read from an object. */
export const ATTRIBUTE_NAMES = ["might", "cost", "damage", "assault", "counters"] as const;
export type AttributeName = (typeof ATTRIBUTE_NAMES)[number];

/** One attribute read of an object ("its Might", "costs of the bound spell"). */
export interface AttributeExpr {
  readonly attribute: AttributeName;
  readonly of: ObjectValueRef;
  /** For `counters`: one counter type; absent counts every counter. */
  readonly counter?: string;
}

/** A number or an object attribute read, compared in a condition. */
export type AttributeOperand = number | AttributeExpr;

/** A dynamic amount derived from the state when it is read. */
export type DynamicAmount =
  | BoundRef
  /** How many objects match the filter, counted when the amount is read (359.3.f.2). */
  | { readonly countOf: ObjectFilter }
  /** The highest effective Might among the matching units, or 0 when none match. */
  | { readonly highestMightOf: ObjectFilter }
  /** Cards `seat` played (Finalized) this turn, relative to the effect's controller (812.1.c). */
  | { readonly playedThisTurn: "you" | "opponent" }
  /** 137, 143.2, 710–711: the Might of the source or a bound object, 0 when absent. */
  | { readonly mightOf: ObjectValueRef }
  /** 206: the printed Energy (default) or Power count of the source or a bound object. */
  | { readonly costOf: ObjectValueRef; readonly part?: "energy" | "power" }
  /** 142.4: the marked damage on the source or a bound object. */
  | { readonly damageOn: ObjectValueRef }
  /** 807: the Assault value of the source or a bound object, 0 when it has none. */
  | { readonly assaultOf: ObjectValueRef }
  /** 814: the Shield value of the source or a bound object, 0 when it has none. */
  | { readonly shieldOf: ObjectValueRef }
  /** The negative of another amount ("-Might equal to the number of…"). */
  | { readonly negate: FixedAmount }
  /** 741–749: the counters on the source or a bound object (one type, or all). */
  | { readonly countersOn: ObjectValueRef; readonly counter?: string }
  /** 194: a player's points, relative to the effect's controller. */
  | { readonly points: "you" | "opponent" }
  /** Points a player scored by Holding this turn, relative to the effect's controller. */
  | { readonly heldPointsThisTurn: "you" | "opponent" }
  /** A turn history counter of `whose` (E12): "for each friendly gear that died this turn". */
  | { readonly turnCount: { readonly event: TurnCounterEvent; readonly whose: "you" | "opponent" } }
  /** "For each of the following tags among your units" (Daisy, Friendship). */
  | { readonly tagsAmong: readonly string[]; readonly of?: ObjectFilter }
  /** 468: the excess damage the triggering event (or combat) assigned. */
  | { readonly excessDamage: true }
  /** 468: "N × amount": the amount multiplied by a fixed factor (Riven - Shattered). */
  | {
      readonly multiply: {
        readonly factor: number;
        readonly amount: FixedAmount;
      };
    }
  /** How many times the source or a bound object is Empowered (828). */
  | { readonly empowerTimesOf: ObjectValueRef }
  /** How many times an object has dealt damage this turn (its source or a bound object). */
  | { readonly dealtDamageThisTurn: ObjectValueRef }
  /** Sum of the base Might bonuses of the cards attached to the source or a bound object (137, 718.4). */
  | { readonly attachmentMightOf: ObjectValueRef }
  /** Seats bound by an `eachPlayer` step, optionally only `you` or the `opponent`. */
  | { readonly countOfSeats: BoundRef; readonly whose?: "you" | "opponent" };

/** Whether a value is a dynamic amount expression (not a cost or a literal). */
const DYNAMIC_AMOUNT_KEYS = [
  "bound",
  "countOf",
  "highestMightOf",
  "playedThisTurn",
  "mightOf",
  "costOf",
  "damageOn",
  "assaultOf",
  "shieldOf",
  "negate",
  "countersOn",
  "points",
  "heldPointsThisTurn",
  "turnCount",
  "tagsAmong",
  "excessDamage",
  "multiply",
  "empowerTimesOf",
  "dealtDamageThisTurn",
  "attachmentMightOf",
  "countOfSeats",
] as const;

export function isDynamicAmount(value: unknown): value is DynamicAmount {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    DYNAMIC_AMOUNT_KEYS.some((key) => Object.hasOwn(value, key))
  );
}

/** An amount known when it is read: fixed or derived from the state now. */
export type FixedAmount =
  | number
  | DynamicAmount
  /**
   * Read when the step evaluates it, not snapshotted at the start of resolution
   * (E11): for an instruction that changes the value itself before reading it
   * ("give +2 Might…, then they deal damage equal to their Mights").
   */
  | { readonly live: DynamicAmount };

export type Amount =
  | FixedAmount
  /** "Up to N": the chooser picks from 0 to N. */
  | { readonly upTo: number }
  /** "Any number". */
  | "any";

/** How two counts or values compare. */
export type ComparisonOp = "eq" | "lt" | "lte" | "gt" | "gte";

/** A comparison against a number ("Might 3 or less", "costs [5] or more"). */
export interface NumberComparison {
  readonly op: ComparisonOp;
  readonly value: number;
}

/** A comparison against an attribute of a bound object ("less Might than the chosen unit"). */
export interface BoundComparison {
  readonly op: ComparisonOp;
  readonly bound: BoundRef;
  /** Offset added to the bound attribute ("Might up to 1 more than the bound unit"). */
  readonly offset?: number;
}
