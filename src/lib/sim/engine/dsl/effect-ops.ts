/**
 * Continuous-effect operations a script can ask for. The Might ops mirror the
 * ones of the layered `ContinuousEffect` (#24); the others are the ones Phase 3
 * adds. Kept in their own file so merging with #24 only touches this one.
 */

import type { CardType } from "../types";
import type { CostExpr } from "./cost";
import type { FilterLocation } from "./filter";
import type { KeywordInstance } from "./keyword";

export type EffectOp =
  /** Layer 2 (479.2): the Base Might becomes `value`. */
  | { readonly kind: "setBaseMight"; readonly value: number }
  /**
   * Layer 4 (479.4). `min`/`max` limit the result ("+3, max 5"): the amount
   * shrinks so the Might ends at the limit, never past 0 (479.4.c).
   */
  | {
      readonly kind: "modifyMight";
      readonly amount: number;
      readonly min?: number;
      readonly max?: number;
    }
  /** Layer 3. */
  | { readonly kind: "grantKeyword"; readonly keyword: KeywordInstance }
  | { readonly kind: "removeKeyword"; readonly keyword: KeywordInstance["id"] }
  /**
   * A cost change applied to playing the object (204.4): `energy` raises
   * (positive) or reduces (negative) it; `power` adds symbols to pay.
   */
  | { readonly kind: "modifyCost"; readonly energy?: number; readonly power?: CostExpr["power"] }
  /** Play the object from another zone, to another location or at another timing. */
  | {
      readonly kind: "permission";
      readonly fromZone?: "hand" | "trash" | "mainDeck" | "banishment";
      readonly toLocation?: FilterLocation;
      readonly timing?: "action" | "reaction";
      readonly types?: readonly CardType[];
    }
  /**
   * 756–758: the object cannot be chosen as a target (355.9.b). `by: "enemy"`:
   * only by spells and abilities its controller's opponents control ("I can't
   * be chosen by enemy spells and abilities", 757.1); without it, by none.
   * Criteria ("all enemy units") still affect it (355.10.d).
   */
  | { readonly kind: "untargetable"; readonly by?: "enemy" };
