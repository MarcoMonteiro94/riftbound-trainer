/**
 * When a Triggered Ability triggers (382–386) or what a Replacement Ability
 * replaces (367): an engine event kind, plus who it must concern.
 */

import type { GameEvent } from "../types";
import type { Condition, Whose } from "./condition";
import type { ObjectFilter } from "./filter";

export type GameEventKind = GameEvent["kind"];

export interface TriggerCondition {
  readonly event: GameEventKind;
  /** The object the event concerns must match (`{ self: true }`: "when I …"). */
  readonly filter?: ObjectFilter;
  /** Attack and Defend Triggers (383.4.e–f): the object gained this designation. */
  readonly role?: "attacker" | "defender";
  /**
   * The player the event is about ("when you draw", "when an opponent
   * scores"), relative to the ability's controller.
   */
  readonly player?: Whose;
  /** Conquer and Hold Triggers (383.4.c–d): how a `scored` event Scored. */
  readonly method?: "conquer" | "hold";
  /** Checked right after the event (383.2.a.1, 383.2.c: "if you control a gear"). */
  readonly condition?: Condition;
}
