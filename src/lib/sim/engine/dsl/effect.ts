/**
 * `EffectSpec`: an effect with a duration as a script describes it ("give +2
 * :rb_might: this turn", "friendly units here have [Shield]"). The executor
 * compiles it into a `ContinuousEffect` (#24).
 */

import type { BoundRef } from "./amount";
import type { Duration } from "./duration";
import type { EffectOp } from "./effect-ops";
import type { ObjectFilter } from "./filter";

export interface EffectSpec {
  /** `self`: the source; a bound ref: what a previous step chose; a filter: every match. */
  readonly affects: "self" | BoundRef | ObjectFilter;
  readonly op: EffectOp;
  readonly duration: Duration;
}
