/**
 * A cost (201–206): the base cost of an activated ability (204.1), an
 * additional cost (204.2) or a cost inside an instruction (204.3, `payToDo`).
 * Every listed part must be paid; an empty cost is free.
 */

import type { PowerSymbol } from "../types";
import type { ObjectFilter } from "./filter";

export interface CostExpr {
  readonly energy?: number;
  readonly power?: readonly PowerSymbol[];
  /** Exhaust the source (:rb_exhaust:). */
  readonly exhaustSelf?: true;
  readonly recycleSelf?: true;
  readonly killSelf?: true;
  readonly spendXp?: number;
  /** Discard cards from hand. */
  readonly discard?: { readonly count: number; readonly filter?: ObjectFilter };
  /**
   * "Pay any amount of energy/power": the amount paid is bound under `bind`
   * for the effect to read.
   */
  readonly payAny?: { readonly of: "energy" | "power"; readonly bind: string };
}
