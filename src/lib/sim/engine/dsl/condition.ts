/**
 * A yes/no question about the game ("if you control 3 or more units", "while
 * I'm at a battlefield", "if it's your turn").
 */

import type { NumberComparison } from "./amount";
import type { ObjectFilter } from "./filter";

export type Condition =
  | { readonly kind: "all"; readonly conditions: readonly Condition[] }
  | { readonly kind: "any"; readonly conditions: readonly Condition[] }
  | { readonly kind: "not"; readonly condition: Condition }
  /** How many objects match `filter`. */
  | { readonly kind: "count"; readonly filter: ObjectFilter; readonly compare: NumberComparison }
  /** The source itself matches `filter` ("while I'm at a battlefield"). */
  | { readonly kind: "source"; readonly filter: ObjectFilter }
  | { readonly kind: "turn"; readonly whose: "yours" | "opponents" }
  /** A previous step bound `name` to something non-empty / non-zero. */
  | { readonly kind: "bound"; readonly bound: string };
