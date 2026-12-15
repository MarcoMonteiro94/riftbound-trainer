/**
 * How many: a number, "up to N", "any number", the size of a set a previous
 * step bound (`{ bound }`), how many objects match a filter (`{ countOf }`,
 * "deal 1 for each friendly unit here"), the highest Might among the units a
 * filter names (`{ highestMightOf }`, "reduced by the highest Might among
 * units you control"), or how many cards a player has played this turn
 * (`{ playedThisTurn }`, 812.1.c).
 */

import type { ObjectFilter } from "./filter";

/** A reference to a value a previous step bound with `bind: name`. */
export interface BoundRef {
  readonly bound: string;
}

/** An amount known when it is read: fixed or derived from the state now. */
export type FixedAmount =
  | number
  | BoundRef
  /** How many objects match the filter, counted when the amount is read (359.3.f.2). */
  | { readonly countOf: ObjectFilter }
  /** The highest effective Might among the matching units, or 0 when none match. */
  | { readonly highestMightOf: ObjectFilter }
  /** Cards `seat` played (Finalized) this turn, relative to the effect's controller (812.1.c). */
  | { readonly playedThisTurn: "you" | "opponent" };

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
