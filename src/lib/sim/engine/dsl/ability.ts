/**
 * Abilities (360–398): the rules structure of an object. A card may have
 * several (362). Four structures are printed: Passive (363–366), Replacement
 * (367–375), Activated (376–381) and Triggered (382–386). A Delayed Ability
 * (390–393) is not printed: a step creates it (`createDelayed`). A Reflexive
 * Trigger (387–389) is the `doThis` step.
 */

import type { Condition } from "./condition";
import type { CostExpr } from "./cost";
import type { DelayedDuration } from "./duration";
import type { EffectSpec } from "./effect";
import type { KeywordInstance } from "./keyword";
import type { Step } from "./step";
import type { TriggerCondition } from "./trigger";

/** "Once each turn", "N times on each of your turns" (371, 383.3.e, 386). */
export interface AbilityLimit {
  readonly per: "turn" | "yourTurn";
  readonly times: number;
}

/**
 * Where the ability works. Abilities of permanents work on the board (365);
 * one that works elsewhere says so (366: "play me only during…" in hand).
 */
export type AbilityZone = "board" | "hand" | "trash" | "banishment" | "championZone" | "legendZone";

interface AbilityBase {
  /** Stable inside the script; linked abilities (394–398) refer to each other by it. */
  readonly id: string;
  readonly limit?: AbilityLimit;
  readonly zone?: AbilityZone;
  /** Keywords bound to this ability with [>] (135.2.e.7), e.g. [Reaction] on an activated ability. */
  readonly keywords?: readonly KeywordInstance[];
}

/** Always on while active (363–366). */
export interface PassiveAbility extends AbilityBase {
  readonly kind: "passive";
  readonly condition?: Condition;
  readonly effects: readonly EffectSpec[];
}

/** "Instead" / "would": replaces an event (367–375). */
export interface ReplacementAbility extends AbilityBase {
  readonly kind: "replacement";
  readonly replaces: TriggerCondition;
  /** The player may choose not to apply it (371.2). */
  readonly optional?: boolean;
  readonly instead: Step;
}

/** "Cost: effect" (376–381). */
export interface ActivatedAbility extends AbilityBase {
  readonly kind: "activated";
  /** The Base Cost before the ":" (204.1.b), option 0 when there are alternatives. */
  readonly cost: CostExpr;
  /**
   * The other Base Costs the player may choose instead ("[1] or [C]",
   * 204.1.b), options 1, 2… of `activateAbility.costChoice`.
   */
  readonly alternativeCosts?: readonly CostExpr[];
  /** "Use this ability only while…" (377.2.b): must hold to activate it. */
  readonly condition?: Condition;
  readonly effect: Step;
}

/** "When / whenever / at …" (382–386). */
export interface TriggeredAbility extends AbilityBase {
  readonly kind: "triggered";
  readonly trigger: TriggerCondition;
  /** 383.3.a: "you may" at its start, decided when it is finalized (`yesNo`). */
  readonly optional?: true;
  /**
   * 383.3.b, 404.1.b: a cost at its start ("you may pay [1] to …"), its base
   * cost, paid when it is finalized. Declining removes it (405.2: not a Counter).
   */
  readonly cost?: CostExpr;
  readonly effect: Step;
}

export type Ability = PassiveAbility | ReplacementAbility | ActivatedAbility | TriggeredAbility;

/**
 * A Delayed Ability (390–393): any other structure (391.1), active only in its
 * window. `once`: it ends after it triggers once ("the next time a friendly
 * unit dies this turn"). The engine creates Delayed Triggers (391.2) and
 * Delayed Passives (391.4) (`dsl/delayed.ts`); Delayed Replacements (391.3)
 * are not modelled yet.
 */
export interface DelayedAbility {
  readonly window: {
    readonly duration: DelayedDuration;
    readonly once?: true;
  };
  readonly ability: Ability;
}
