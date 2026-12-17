/**
 * When a Triggered Ability triggers (382–386) or what a Replacement Ability
 * replaces (367): an engine event kind, plus who it must concern.
 */

import type { GameEvent, GamePhase, RuneAbility, TurnStep } from "../types";
import type { NumberComparison } from "./amount";
import type { Condition, Whose } from "./condition";
import type { BattlefieldStatus, ObjectFilter } from "./filter";

export type GameEventKind = GameEvent["kind"];

/** The implicit binding of a Triggered Ability's effect: the object(s) the event concerned as "it". */
export const TRIGGER_SUBJECT_BINDING = "it";

/**
 * The implicit numeric binding of a Triggered Ability's effect: how many times
 * its controller has played this ability this turn, this play included
 * ("if this is the third time you've played this ability this turn").
 */
export const ABILITY_PLAYS_BINDING = "abilityPlays";

export interface TriggerCondition {
  readonly event: GameEventKind;
  /** The object the event concerns must match (`{ self: true }`: "when I …"). */
  readonly filter?: ObjectFilter;
  /**
   * `attached` only: the Equipment attached must match this filter ("when you
   * attach an Equipment to me"). The `filter` names the unit it is attached to.
   */
  readonly attachFilter?: ObjectFilter;
  /** `unitKilled` only: who killed it, relative to the ability's controller ("you kill a unit"). */
  readonly killer?: Whose;
  /** `unitKilled` only: whether the killing source was a spell or an ability. */
  readonly attributedTo?: "spell" | "ability";
  /** Attack and Defend Triggers (383.4.e–f): the object gained this designation. */
  readonly role?: "attacker" | "defender";
  /**
   * The player the event is about ("when you draw", "when an opponent
   * scores"), relative to the ability's controller.
   */
  readonly player?: Whose;
  /** Conquer and Hold Triggers (383.4.c–d): how a `scored` event Scored. */
  readonly method?: "conquer" | "hold";
  /**
   * The battlefield the event names had this status (170.11) in the state
   * right before the event (383.2.c). Used by "when I conquer an open /
   * uncontrolled battlefield": the Conquer reads the battlefield before it
   * became controlled (Yone - Blademaster; 469, and its erratum reading
   * "open" as uncontrolled before the Conquer).
   */
  readonly beforeBattlefieldStatus?: BattlefieldStatus;
  /**
   * "… here": the battlefield the event names (a Score, a Showdown, a Combat)
   * is the source's Location, or the source itself when it is a battlefield.
   * An event that names no battlefield never matches.
   */
  readonly here?: true;
  /**
   * A `unitMoved` trigger: the unit Moved from the source's Location ("from my
   * location"). Read on the state before the Move. A battlefield source is at
   * its own battlefield ("from here").
   */
  readonly fromHere?: true;
  /** A `unitMoved` trigger: the kind of Location the unit Moved from ("from a battlefield"). */
  readonly from?: "base" | "battlefield";
  /**
   * A `targeted` trigger: whether the Chain Item choosing the targets is a
   * spell or an ability ("with a spell").
   */
  readonly sourceType?: "spell" | "ability";
  /**
   * The moment of the turn a `phaseStarted` or `stepStarted` names: "at the
   * end of turn" is the Ending Step (317.1.a, `step: "ending"`), "at the start
   * of the Beginning Phase" its Beginning Step (315.2.a.1).
   */
  readonly phase?: GamePhase;
  readonly step?: TurnStep;
  /**
   * `countersChanged` only: the counter type ("buff", …) and whether counters
   * were placed (`"added"`), removed (`"removed"`) or spent (`"spent"`, 745).
   */
  readonly counter?: string;
  readonly counterChange?: "added" | "removed" | "spent";
  /**
   * `mightChanged` only: the unit's Might rose from below this value to at
   * least it ("When my Might becomes 10 or more").
   */
  readonly mightAtLeast?: number;
  /**
   * `mightChanged` only: the unit's Might dropped by at least this much
   * ("when you reduce the Might of an enemy unit here by 1 or more").
   */
  readonly mightDecreasedBy?: number;
  /** `combatEnded` only: the Combat Result relative to the ability's controller. */
  readonly combatResult?: "win" | "lose" | "noResult";
  /**
   * `runeActivated` only: the rune's Add ability (`"exhaust"` or `"recycle"`).
   */
  readonly ability?: RuneAbility;
  /**
   * `abilityActivated` only: the Energy cost of the activated ability ("with
   * Energy cost 7 or more", Nasus - Curator of the Sands). `filter` still
   * describes the source card; this reads the ability's own Base Cost.
   */
  readonly abilityCost?: NumberComparison;
  /**
   * "one or more": the ability triggers once for all the matching events of
   * the same batch (one step/resolution), with every matching subject under
   * the implicit "it" binding.
   */
  readonly batch?: true;
  /** With `batch`: trigger only when at least this many subjects matched in the batch. */
  readonly batchAtLeast?: number;
  /** "the first time each turn": trigger only when the matching occurrence is the first this turn. */
  readonly first?: true;
  /** "when you play your second card in a turn": trigger only on occurrence `nth` this turn. */
  readonly nth?: number;
  /**
   * `unitMoved` only: the Destination must be a battlefield matching this
   * filter ("to a battlefield other than mine"; Bases never match).
   */
  readonly destination?: ObjectFilter;
  /** Checked right after the event (383.2.a.1, 383.2.c: "if you control a gear"). */
  readonly condition?: Condition;
  /**
   * For a Play Effect on a permanent ("when you play me to a battlefield"):
   * the Location chosen for the play (355.2), read from the Chain Item because
   * the card is still on the Chain when `cardPlayed` is matched. A spell has no
   * Location and never matches.
   */
  readonly playedTo?: "base" | "battlefield";
}
