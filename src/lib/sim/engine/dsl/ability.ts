/**
 * Abilities (360–398): the rules structure of an object. A card may have
 * several (362). Four structures are printed: Passive (363–366), Replacement
 * (367–375), Activated (376–381) and Triggered (382–386). A Delayed Ability
 * (390–393) is not printed: a step creates it (`createDelayed`). A Reflexive
 * Trigger (387–389) is the `doThis` step.
 */

import type { ScriptReplacementEvent } from "../replacement";
import type { CardInstanceId } from "../types";
import type { BattlefieldTokenName } from "./token";
import type { ObjectFilter } from "./filter";
import type { BoundRef } from "./amount";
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
  /** "… for the first time each turn" per player: each player has their own count. */
  readonly perPlayer?: true;
}

/**
 * Where the ability works. Abilities of permanents work on the board (365);
 * one that works elsewhere says so (366: "play me only during…" in hand).
 */
export type AbilityZone =
  "board" | "hand" | "trash" | "banishment" | "championZone" | "legendZone" | "mainDeck";

interface AbilityBase {
  /** Stable inside the script; linked abilities (394–398) refer to each other by it. */
  readonly id: string;
  readonly limit?: AbilityLimit;
  readonly zone?: AbilityZone;
  /** Keywords bound to this ability with [>] (135.2.e.7), e.g. [Reaction] on an activated ability. */
  readonly keywords?: readonly KeywordInstance[];
  /**
   * Runtime only: the game object whose Linked Abilities set (394–398) this
   * ability belongs to. Set on attached Effect Text, whose abilities the
   * Top-Most Card supplies the source for (435.1.c) while the linked set is
   * still the Equipment's.
   */
  readonly linkSource?: CardInstanceId;
}

/** Always on while active (363–366). */
export interface PassiveAbility extends AbilityBase {
  readonly kind: "passive";
  readonly condition?: Condition;
  readonly effects: readonly EffectSpec[];
}

/** An edit to the entrance event itself. The destination binds a battlefield. */
export interface ModifyEntry {
  readonly kind: "modifyEntry";
  readonly exhausted?: boolean;
  readonly destination?: BoundRef | ObjectFilter;
  /** "Add the [X] battlefield token to the board if it's not there already; I enter there" (Baron Nashor). */
  readonly addBattlefield?: BattlefieldTokenName;
}

/**
 * An edit to a `playToken` event: play `additionalCopies` extra copies
 * alongside the original token (Zilean - Time Mage), or play another token
 * (`token`, with optional `keywords`) in its place (Heimerdinger - Academy
 * Instructor).
 */
export interface ModifyPlayToken {
  readonly kind: "modifyPlayToken";
  readonly additionalCopies?: number;
  readonly token?: string;
  readonly keywords?: ReadonlyArray<KeywordInstance>;
}

/** A numeric edit to an event payload: a fixed value, or add/multiply. */
export type EventNumberEdit = number | { readonly add?: number; readonly multiply?: number };

/** Where a `wouldDraw` or `wouldGoToTrash` event must go instead. */
export type EventDestination = "hand" | "trash" | "banishment";

/** An edit to the event itself: its damage, points, Might or destination (E14). */
export interface ModifyEvent {
  readonly kind: "modifyEvent";
  readonly damageAmount?: EventNumberEdit;
  readonly points?: EventNumberEdit;
  readonly mightAmount?: EventNumberEdit;
  readonly destination?: EventDestination;
  /** Channel an additional number of runes exhausted ("channel that many runes plus 1 exhausted rune"). */
  readonly extraExhaustedRunes?: EventNumberEdit;
}

/** "As" / "instead": replaces a game action before it happens (367–375). */
export interface ReplacementAbility extends AbilityBase {
  readonly kind: "replacement";
  readonly event: ScriptReplacementEvent;
  readonly filter: ObjectFilter & { readonly from?: "mainDeck" };
  readonly condition?: Condition;
  /** Replacement instructions can refer to the affected object as { bound: "event" }. */
  readonly replaceWith: readonly (Step | ModifyEntry | ModifyPlayToken | ModifyEvent)[] | "skip";
  readonly mode: "as" | "instead";
  readonly may?: boolean;
  /** 371: the player pays this cost to apply the replacement ("they may pay ... instead"). */
  readonly cost?: CostExpr;
  /** Who pays `cost`: the source's controller (default) or the affected seat ("its controller may pay"). */
  readonly paidBy?: "controller" | "affected";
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
  /** 378.2: any player may activate this ability, even without controlling the source. */
  readonly anyPlayer?: true;
  readonly effect: Step;
}

/** "When / whenever / at …" (382–386). */
export interface TriggeredAbility extends AbilityBase {
  readonly kind: "triggered";
  readonly trigger: TriggerCondition;
  /**
   * Whose player performs this ability's "may", cost, targets and effect when
   * that is not the source's controller: `"eventPlayer"` ("they may", "that
   * player may", 383.3.a–b).
   */
  readonly actor?: "eventPlayer";
  /** 383.3.a: "you may" at its start, decided when it is finalized (`yesNo`). */
  readonly optional?: true;
  /**
   * 383.3.b, 404.1.b: a cost at its start ("you may pay [1] to …"), its base
   * cost, paid when it is finalized. Declining removes it (405.2: not a Counter).
   */
  readonly cost?: CostExpr;
  /**
   * #748: the printed rules line (0-based in the catalogue `rulesText`) this
   * ability comes from, when the card prints more than one triggered line and
   * the prompt must say which one triggered.
   */
  readonly printedLine?: number;
  readonly effect: Step;
}

export type Ability = PassiveAbility | ReplacementAbility | ActivatedAbility | TriggeredAbility;

/**
 * A Delayed Ability (390–393): any other structure (391.1), active only in its
 * window. `once`: it ends after it triggers once ("the next time a friendly
 * unit dies this turn"). The engine creates Delayed Triggers (391.2) and
 * Delayed Passives (391.4), and Delayed Replacements (391.3).
 */
export interface DelayedAbility {
  readonly window: {
    readonly duration: DelayedDuration;
    readonly once?: true;
    /**
     * For a `once` Delayed Passive: the played card that consumes it ("the next
     * spell you play this turn"); any card when absent.
     */
    readonly filter?: ObjectFilter;
  };
  readonly ability: Ability;
}
