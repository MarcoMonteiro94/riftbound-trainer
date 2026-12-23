/**
 * Restrictions and conditional combat rules (363–366, 756–758, 467.2.c.6).
 * They are ordinary continuous effects (`EffectOp`: `restriction`, `ignoreTank`,
 * `assignedLast`, `anyDamageKills`) derived by the providers (passives,
 * delayed passives, stored effects) and read through the helpers below, so a
 * rule never looks for a card by name.
 */

import type { EffectProvider } from "./layers";
import { allEffects } from "./layers";
import {
  ANY_DAMAGE_KILLS_EFFECTS,
  ASSIGNED_LAST_EFFECTS,
  CHANNEL_LIMIT_EFFECTS,
  IGNORE_TANK_EFFECTS,
  RESTRICTION_EFFECTS,
  SUPPRESS_TRIGGER_EFFECTS,
  type EffectOpFilter,
} from "./effect-filters";
import type {
  CardDefinitionMap,
  CardInstanceId,
  ContinuousEffect,
  GameState,
  Location,
  Seat,
} from "./types";
import type { KeywordId } from "./dsl/keyword";
import type { RestrictionAction } from "./dsl/effect-ops";
import { locateCard } from "./zones";

export type RestrictionSubject = CardInstanceId | Seat;

export interface RestrictionContext {
  /** The battlefield a Score, a play or a Move destination concerns ("at: here"). */
  readonly battlefield?: CardInstanceId;
  /** The card a play restriction concerns ("spells with the named name"). */
  readonly cardName?: string;
  /** What is performing the restricted action, when the restriction names a source kind. */
  readonly sourceType?: "spell" | "ability";
  /** The seat performing the restricted action, for "enemy spells and abilities". */
  readonly sourceSeat?: Seat;
}

function isAtBattlefield(
  state: GameState,
  sourceId: CardInstanceId,
  battlefield: CardInstanceId,
): boolean {
  const where = locateCard(state, sourceId);
  if (where === null) return false;
  if (where.zone === "battlefieldCard")
    return state.battlefields[where.battlefield]!.card === battlefield;
  if (where.zone !== "battlefield") return false;
  return state.battlefields[where.battlefield]!.card === battlefield;
}

function effectsFor(
  state: GameState,
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[],
  filter: EffectOpFilter,
): ContinuousEffect[] {
  return allEffects(state, defs, providers, filter);
}

/** The controller a restriction's "enemy" compares against: a card's controller, or the seat itself. */
function restrictionController(state: GameState, subject: RestrictionSubject): Seat | null {
  if (typeof subject === "string" && Object.hasOwn(state.cards, subject)) {
    return state.cards[subject as CardInstanceId]!.controller;
  }
  return subject === "p1" ? "p1" : subject === "p2" ? "p2" : null;
}

/** Whether the active effects prohibit `action` on `subject`. */
export function hasRestriction(
  state: GameState,
  defs: CardDefinitionMap,
  subject: RestrictionSubject,
  action: RestrictionAction,
  providers: readonly EffectProvider[],
  context: RestrictionContext = {},
  effects?: readonly ContinuousEffect[],
): boolean {
  return (effects ?? effectsFor(state, defs, providers, RESTRICTION_EFFECTS)).some(
    (effect) =>
      effect.target === subject &&
      effect.op.kind === "restriction" &&
      effect.op.action === action &&
      (effect.op.at !== "here" ||
        (context.battlefield !== undefined &&
          isAtBattlefield(state, effect.sourceId, context.battlefield))) &&
      (effect.op.by === undefined ||
        (context.sourceSeat !== undefined &&
          restrictionController(state, subject) !== null &&
          (effect.op.by === "enemy"
            ? restrictionController(state, subject) !== context.sourceSeat
            : restrictionController(state, subject) === context.sourceSeat))) &&
      (effect.op.namedCard !== true ||
        (context.cardName !== undefined &&
          state.cards[effect.sourceId]?.namedCard === context.cardName)) &&
      (effect.op.sourceType === undefined ||
        (context.sourceType !== undefined &&
          (effect.op.sourceType === "spellOrAbility" ||
            effect.op.sourceType === context.sourceType))),
  );
}

/**
 * 382–386, 816: whether the keyword-derived triggered abilities of `seat` at
 * `location` are suppressed. `keyword` is the keyword the ability comes from.
 * A `suppressTrigger` with `at: "here"` works only at the source's battlefield
 * (never at a Base); without `keyword`, it suppresses every keyword trigger.
 */
export function isKeywordTriggerSuppressed(
  state: GameState,
  defs: CardDefinitionMap,
  seat: Seat,
  location: Location | null,
  keyword: KeywordId,
  providers: readonly EffectProvider[],
): boolean {
  if (location === null) return false;
  return effectsFor(state, defs, providers, SUPPRESS_TRIGGER_EFFECTS).some(
    (effect) =>
      effect.target === seat &&
      effect.op.kind === "suppressTrigger" &&
      (effect.op.keyword === undefined || effect.op.keyword === keyword) &&
      (effect.op.at !== "here" ||
        (location.kind === "battlefield" && isAtBattlefield(state, effect.sourceId, location.id))),
  );
}

/** 467.2.c.6: the unit must be assigned combat damage last. */
export function isAssignedLast(
  state: GameState,
  defs: CardDefinitionMap,
  unit: CardInstanceId,
  providers: readonly EffectProvider[],
): boolean {
  return effectsFor(state, defs, providers, ASSIGNED_LAST_EFFECTS).some(
    (effect) => effect.target === unit && effect.op.kind === "assignedLast",
  );
}

/** 815.1.b: `seat` ignores [Tank] while assigning combat damage at `battlefield`. */
export function ignoresTank(
  state: GameState,
  defs: CardDefinitionMap,
  seat: Seat,
  battlefield: CardInstanceId,
  providers: readonly EffectProvider[],
): boolean {
  return effectsFor(state, defs, providers, IGNORE_TANK_EFFECTS).some(
    (effect) =>
      effect.target === seat &&
      effect.op.kind === "ignoreTank" &&
      (effect.op.at !== "here" || isAtBattlefield(state, effect.sourceId, battlefield)),
  );
}

/**
 * 142.4.b: whether the active effects make any amount of `seat`'s damage enough
 * to kill `unit` ("Any amount of your damage is enough to kill enemy units").
 * The unit must be an enemy unit of `seat`.
 */
export function anyDamageKills(
  state: GameState,
  defs: CardDefinitionMap,
  seat: Seat,
  unit: CardInstanceId,
  providers: readonly EffectProvider[],
): boolean {
  const card = state.cards[unit];
  if (!card || card.controller === seat) return false;
  return effectsFor(state, defs, providers, ANY_DAMAGE_KILLS_EFFECTS).some(
    (effect) => effect.target === seat && effect.op.kind === "anyDamageKills",
  );
}

/**
 * 315.3.b: the most runes `seat` may channel in their Channel Phase ("players
 * only channel 1 rune at the start of their Channel Phase"), or undefined when
 * no effect caps it. Several caps: the most restrictive.
 */
export function channelPhaseLimit(
  state: GameState,
  defs: CardDefinitionMap,
  seat: Seat,
  providers: readonly EffectProvider[],
): number | undefined {
  let limit: number | undefined;
  for (const effect of effectsFor(state, defs, providers, CHANNEL_LIMIT_EFFECTS)) {
    if (effect.target !== seat || effect.op.kind !== "channelLimit") continue;
    limit = limit === undefined ? effect.op.amount : Math.min(limit, effect.op.amount);
  }
  return limit;
}

/** Whether any seat's active rule makes `unit` die from the damage marked on it. */
export function anyDamageLethal(
  state: GameState,
  defs: CardDefinitionMap,
  unit: CardInstanceId,
  providers: readonly EffectProvider[],
): boolean {
  const card = state.cards[unit];
  if (!card || card.damage <= 0) return false;
  const seats = (Object.keys(card.damageBy) as Seat[]).filter(
    (seat) => (card.damageBy[seat] ?? 0) > 0,
  );
  return seats.some((seat) => anyDamageKills(state, defs, seat, unit, providers));
}
