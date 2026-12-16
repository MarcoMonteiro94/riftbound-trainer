/**
 * Standard Move (144): the inherent ability of every unit to Move between its
 * controller's Base and a battlefield, paying the cost of exhausting it.
 *
 * A Discretionary Action (421.3) of the Turn Player, with Priority (312,
 * 411), in their Main Phase and a Neutral Open State (144.1.a–c). Several
 * units may Move at once, from different Origins, to one Destination; their
 * costs are paid together (144.3). Only the controller of a unit decides on
 * its inherent abilities (191.4). The Move itself is `moveUnits`, which also
 * covers 144.4.a.1 / 451.2 (a battlefield with units of 2 other players).
 */

import type { Draft } from "immer";
import { assertPriority } from "./chain";
import type { Reject } from "./errors";
import { hasKeyword } from "./keywords";
import type { EffectProvider } from "./layers";
import { moveUnits } from "./movement";
import { hasRestriction } from "./restrictions";
import { battlefieldIndex, locationOf } from "./query";
import type { Reducer } from "./reducers";
import type { CardDefinitionMap, CardInstanceId, GameState, Location, Seat } from "./types";
import { locateCard } from "./zones";
import { tokenDefinitionId } from "./dsl/token";

/** What a Standard Move rule looks at for one unit. */
export interface StandardMoveCandidate {
  readonly state: GameState;
  readonly defs: CardDefinitionMap;
  readonly seat: Seat;
  readonly unit: CardInstanceId;
  /** Where the unit is now: its Origin. */
  readonly from: Location;
  /** The common Destination. */
  readonly to: Location;
  /** The effect providers of the call, to read the unit's keywords (Ganking, 810). */
  readonly providers?: readonly EffectProvider[];
}

/** Whether a Standard Move from `from` to `to` is allowed for the unit (144.4). */
export type StandardMoveRule = (candidate: StandardMoveCandidate) => boolean;

/** 144.4.a: from its controller's Base to a battlefield. */
export const baseToBattlefield: StandardMoveRule = ({ seat, from, to }) =>
  from.kind === "base" && from.seat === seat && to.kind === "battlefield";

/** 144.4.b: from a battlefield to its controller's Base. */
export const battlefieldToBase: StandardMoveRule = ({ seat, from, to }) =>
  from.kind === "battlefield" && to.kind === "base" && to.seat === seat;

/**
 * 144.4.c, 810: a unit with Ganking, printed or granted, may Move from a
 * battlefield to another one. It only adds permissions (810.1.c.1): the other
 * rules stay as they are.
 */
export const gankingBattlefieldToBattlefield: StandardMoveRule = ({
  state,
  defs,
  unit,
  from,
  to,
  providers,
}) =>
  from.kind === "battlefield" &&
  to.kind === "battlefield" &&
  hasKeyword(state, defs, unit, "ganking", providers ?? []);

/**
 * The Baron Pit battlefield token: "Units can move here from anywhere." It
 * adds a Destination (`to`) allowed from any board Location, for either
 * player's units.
 */
export const baronPitFromAnywhere: StandardMoveRule = ({ state, to }) => {
  if (to.kind !== "battlefield") return false;
  const field = state.battlefields.find((bf) => bf.card === to.id);
  const card = field === undefined ? undefined : state.cards[field.card];
  return card !== undefined && card.defId === tokenDefinitionId("Baron Pit");
};

/**
 * The Origin → Destination pairs a Standard Move allows; a unit may Move when
 * any rule allows it. The default `EngineRules.standardMoveDestinations`.
 */
export const STANDARD_MOVE_DESTINATIONS: readonly StandardMoveRule[] = Object.freeze([
  baseToBattlefield,
  battlefieldToBase,
  gankingBattlefieldToBattlefield,
  baronPitFromAnywhere,
]);

/** 144.1: the Turn Player, in their Main Phase, Neutral Open, with Priority. */
function assertTiming(state: GameState, seat: Seat, reject: Reject): void {
  if (state.status.kind !== "playing") reject("game_not_started", "The game has not started");
  if (seat !== state.turn.turnPlayer) {
    reject("not_your_turn", `Only the Turn Player, ${state.turn.turnPlayer}, may Standard Move`);
  }
  if (state.turn.phase !== "main") {
    reject("invalid_phase", `A Standard Move is made in the Main Phase, not ${state.turn.phase}`);
  }
  if (state.showdown !== null) {
    reject("showdown_in_progress", "No Standard Move during a Showdown or Combat (144.1.c)");
  }
  if (state.chain.items.length > 0 || state.resolving) {
    reject("chain_not_empty", "No Standard Move in a Closed State (144.1.b)");
  }
  assertPriority(state, seat, reject);
}

/** A unit on the board (its Base or a battlefield), controlled by `seat` and ready. Returns its Origin. */
function assertUnit(
  state: GameState,
  defs: CardDefinitionMap,
  seat: Seat,
  unit: CardInstanceId,
  reject: Reject,
): Location {
  const card = Object.hasOwn(state.cards, unit) ? state.cards[unit] : undefined;
  if (!card) return reject("card_not_found", `No card ${unit}`);
  const where = locateCard(state, unit);
  const from = locationOf(state, unit);
  const def = Object.hasOwn(defs, card.defId) ? defs[card.defId] : undefined;
  const onBoard =
    where?.zone === "base" || (where?.zone === "battlefield" && where.slot === "units");
  if (!from || !onBoard || def?.type !== "unit") {
    return reject("invalid_target", `${unit} is not a unit on the board`);
  }
  if (card.controller !== seat) {
    reject("not_controller", `${card.controller} controls ${unit}, not ${seat} (191.4)`);
  }
  if (card.exhausted) reject("card_exhausted", `${unit} is exhausted (144.2)`);
  return from;
}

/**
 * 144: `seat` Moves `unitIds` to `destination`. Every unit must pass every
 * check before anything changes (144.3.c); then all are exhausted (the cost,
 * 144.2) and Move together through `moveUnits`.
 */
export const standardMove: Reducer<"standardMove"> = (draft, intent, { defs, rules, reject }) => {
  const state = draft as GameState;
  const { seat, unitIds, destination } = intent;
  assertTiming(state, seat, reject);

  if (destination.kind === "battlefield" && battlefieldIndex(state, destination.id) < 0) {
    reject("invalid_location", `No battlefield ${destination.id}`);
  }
  for (const unit of unitIds) {
    const from = assertUnit(state, defs, seat, unit, reject);
    // A Move goes somewhere else (447): checked here so no rule can let a
    // unit "move" to where it is, which `moveUnits` treats as an engine bug.
    const stays =
      from.kind === destination.kind &&
      (from.kind === "base"
        ? from.seat === (destination as typeof from).seat
        : from.id === (destination as typeof from).id);
    const candidate = {
      state,
      defs,
      seat,
      unit,
      from,
      to: destination,
      providers: rules.effectProviders,
    };
    if (
      hasRestriction(state, defs, unit, "move", rules.effectProviders) ||
      (destination.kind === "base" &&
        hasRestriction(state, defs, unit, "moveToBase", rules.effectProviders))
    ) {
      reject("restricted", `${unit} cannot Move to ${describe(destination)}`);
    }
    if (stays || !rules.standardMoveDestinations.some((allows) => allows(candidate))) {
      reject(
        "invalid_location",
        `${unit} cannot Standard Move from ${describe(from)} to ${describe(destination)} (144.4)`,
      );
    }
  }

  for (const unit of unitIds) (draft as Draft<GameState>).cards[unit]!.exhausted = true;
  const events: ReturnType<Reducer<"standardMove">> = [];
  moveUnits(draft, unitIds, destination, { cause: "standard", by: seat, rules, defs }, events);
  return events;
};

function describe(location: Location): string {
  return location.kind === "base" ? `${location.seat}'s Base` : `battlefield ${location.id}`;
}
