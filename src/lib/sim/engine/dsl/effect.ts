/**
 * `EffectSpec`: an effect with a duration as a script describes it ("give +2
 * :rb_might: this turn", "friendly units here have [Shield]"). The executor
 * compiles it into a `ContinuousEffect` (#24).
 */

import type { BoundRef } from "./amount";
import type { Whose } from "./condition";
import type { Duration } from "./duration";
import type { EffectOp } from "./effect-ops";
import type { ObjectFilter } from "./filter";

/** A player as what an effect affects. */
export interface PlayerRef {
  readonly player: Whose;
}

export interface EffectSpec {
  /**
   * `self`: the source; a bound ref: what a previous step chose; a filter:
   * every match; `{ player }`: a player, relative to the source's controller
   * ("you may play…", "your spells cost…"), for the ops outside the layers.
   */
  readonly affects: "self" | BoundRef | ObjectFilter | PlayerRef;
  readonly op: EffectOp;
  readonly duration: Duration;
}
