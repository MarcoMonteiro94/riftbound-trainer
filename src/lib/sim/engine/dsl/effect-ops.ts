/**
 * Continuous-effect operations a script can ask for. The Might ops mirror the
 * ones of the layered `ContinuousEffect` (#24); the others are the ones Phase 3
 * adds. Kept in their own file so merging with #24 only touches this one.
 */

import type { CardType } from "../types";
import type { FixedAmount } from "./amount";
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
   * A change to the total cost of playing the object (356, `costs.ts`). Each
   * field is one modifier, applied in its step of 356:
   * - `replaceBase` (356.1.a, "for [Cost]") and `ignore` (356.1.b, "ignoring
   *   its cost / Energy cost / Power cost");
   * - `additional` (356.2): a mandatory or, when `optional`, chosen additional cost;
   * - `increase` (356.3) and `energy` > 0 / `power` (shorthand increases);
   * - `discount` (356.4, "cost [N] less") and `energy` < 0 (a shorthand
   *   discount of the total);
   * - `setTotal` (356.5, "ignoring any and all costs": `{}`).
   */
  | ({ readonly kind: "modifyCost" } & CostModifierFields)
  /** Play the object from another zone, to another location or at another timing. */
  | {
      readonly kind: "permission";
      readonly fromZone?: "hand" | "trash" | "mainDeck" | "banishment";
      readonly toLocation?: FilterLocation;
      /** "…to an open battlefield" (170.11.c): only the battlefields no one occupies or controls. */
      readonly openOnly?: true;
      readonly timing?: "action" | "reaction";
      readonly types?: readonly CardType[];
    }
  /**
   * 756–758: the object cannot be chosen as a target (355.9.b). `by: "enemy"`:
   * only by spells and abilities its controller's opponents control ("I can't
   * be chosen by enemy spells and abilities", 757.1); without it, by none.
   * Criteria ("all enemy units") still affect it (355.10.d).
   */
  | { readonly kind: "untargetable"; readonly by?: "enemy" }
  /**
   * 712–715: "your spells and abilities deal N Bonus Damage". It affects a
   * player (`affects: { player }`): every Deal of that player's spells and
   * abilities gets `amount` more damage, once however many instances there are
   * (714), and only when the Deal deals damage at all (715.4). Not a layer.
   * It may also affect the units a filter matches ("spells and abilities
   * affecting units here each deal 1 Bonus Damage", Void Gate): every Deal,
   * of either player, gets `amount` more damage on each of those units; it is
   * summed with the player's (714). A split Deal takes none of it (715.3).
   */
  | { readonly kind: "bonusDamage"; readonly amount: number };

/** An Energy and Power cost of a cost modifier (the parts paid from the Rune Pool). */
export interface PoolCostExpr {
  readonly energy?: number;
  readonly power?: CostExpr["power"];
}

/**
 * 356.4: "cost [`amount`] less". `component` limits it to the Energy or the
 * Power of the cost (356.4.c, applied before the discounts of the total,
 * 356.4.d); without it, it reduces the total's Energy. `min`: the cost this
 * discount alone cannot go below (356.4.e).
 */
export interface CostDiscount {
  readonly component?: "energy" | "power";
  /** "cost [amount] less": a fixed amount or one read when the cost is paid ("for each…"). */
  readonly amount: FixedAmount;
  readonly min?: FixedAmount;
}

/** The modifiers of a `modifyCost` op (see `EffectOp`). */
export interface CostModifierFields {
  /**
   * By default a modifier applies to playing a card. `equip` applies to an
   * Equip ability (and through Weaponmaster); `activated` to any activated
   * ability of the source or controller ("This ability costs [N] less").
   */
  readonly appliesTo?: "equip" | "activated";
  /** An Equip Energy discount equal to the effective Might of the chosen Unit (206.1). */
  readonly discountByEquipTargetMight?: true;
  /** Shorthand: > 0 increases the Energy (356.3), < 0 discounts the total (356.4). */
  readonly energy?: number;
  /** Shorthand: Power symbols added to the cost (356.3). */
  readonly power?: CostExpr["power"];
  readonly replaceBase?: PoolCostExpr;
  readonly ignore?: {
    readonly energy?: true;
    readonly power?: true;
    /** "Ignoring its cost" (356.1.b.1): both. */
    readonly all?: true;
  };
  readonly additional?: { readonly cost: PoolCostExpr; readonly optional: boolean };
  readonly increase?: PoolCostExpr;
  readonly discount?: CostDiscount;
  readonly setTotal?: PoolCostExpr;
}
