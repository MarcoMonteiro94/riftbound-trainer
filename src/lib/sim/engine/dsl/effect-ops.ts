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
  | { readonly kind: "setBaseMight"; readonly value: number }
  | { readonly kind: "modifyMight"; readonly amount: number }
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
  | { readonly kind: "untargetable" };
