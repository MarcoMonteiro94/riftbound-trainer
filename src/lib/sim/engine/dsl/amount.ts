/**
 * How many: a number, "up to N", "any number", the size of a set a previous
 * step bound (`{ bound }`), or how many objects match a filter (`{ countOf }`,
 * "deal 1 for each friendly unit here").
 */

import type { ObjectFilter } from "./filter";

/** A reference to a value a previous step bound with `bind: name`. */
export interface BoundRef {
  readonly bound: string;
}

export type Amount =
  | number
  /** "Up to N": the chooser picks from 0 to N. */
  | { readonly upTo: number }
  /** "Any number". */
  | "any"
  /** As many as the bound set holds (or the bound number). */
  | BoundRef
  /** How many objects match the filter, counted when the amount is read (359.3.f.2). */
  | { readonly countOf: ObjectFilter };

/** A comparison against a number ("Might 3 or less", "costs [5] or more"). */
export interface NumberComparison {
  readonly op: "eq" | "lt" | "lte" | "gt" | "gte";
  readonly value: number;
}
