/**
 * When a Triggered Ability triggers (382–386) or what a Replacement Ability
 * replaces (367): an engine event kind, plus who it must concern.
 */

import type { GameEvent } from "../types";
import type { Condition } from "./condition";
import type { ObjectFilter } from "./filter";

export type GameEventKind = GameEvent["kind"];

export interface TriggerCondition {
  readonly event: GameEventKind;
  /** The object the event concerns must match (`{ self: true }`: "when I …"). */
  readonly filter?: ObjectFilter;
  /** Attack and Defend Triggers (383.4.e–f): the object gained this designation. */
  readonly role?: "attacker" | "defender";
  /** Checked when the event happens ("if you control a gear"). */
  readonly condition?: Condition;
}
