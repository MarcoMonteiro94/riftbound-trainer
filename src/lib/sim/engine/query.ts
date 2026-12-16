/**
 * Pure queries on battlefields and locations (170.11, 190, 197–200, 355.2.a)
 * and on the Showdown State (343).
 *
 * Cards (Phase 3) and Combat (Phase 2) read the board through these. Contested
 * is not exposed here: effects cannot reference it yet (190.3.d).
 */

import { ConservationError } from "./errors";
import type {
  BattlefieldState,
  CardDefinitionMap,
  CardInstanceId,
  CombatState,
  GameState,
  Location,
  Seat,
} from "./types";
import { locateCard } from "./zones";
import { isUnitGear } from "./types";

/** Index of the battlefield whose card is `id` in `state.battlefields`, or -1. */
export function battlefieldIndex(state: GameState, id: CardInstanceId): number {
  return state.battlefields.findIndex((bf) => bf.card === id);
}

/** The battlefield whose card is `id`. Throws for an unknown id (an engine bug). */
export function getBattlefield(state: GameState, id: CardInstanceId): BattlefieldState {
  const bf = state.battlefields.find((candidate) => candidate.card === id);
  if (!bf) throw new ConservationError(`No battlefield ${id}`);
  return bf;
}

/**
 * The Location of a permanent (197–200): a Base or a battlefield. Null for a
 * card off the board, a facedown card (107.3.e), a legend or champion zone
 * card, or a battlefield card itself.
 */
export function locationOf(state: GameState, id: CardInstanceId): Location | null {
  const where = locateCard(state, id);
  if (where?.zone === "base") return { kind: "base", seat: where.seat };
  if (where?.zone === "battlefield") {
    return { kind: "battlefield", id: state.battlefields[where.battlefield]!.card };
  }
  return null;
}

/** The units at `loc`, in zone order. A Base also holds runes and gear, so it needs `defs`. */
export function unitsAt(
  state: GameState,
  defs: CardDefinitionMap,
  loc: Location,
): CardInstanceId[] {
  if (loc.kind === "battlefield") return [...getBattlefield(state, loc.id).units];
  return state.players[loc.seat].base.filter((id) => {
    const defId = state.cards[id]?.defId;
    return (
      defId !== undefined &&
      Object.hasOwn(defs, defId) &&
      (defs[defId]!.type === "unit" || isUnitGear(state, id))
    );
  });
}

/** Who controls the battlefield (190.2), null when no one does. */
export function controllerOf(state: GameState, id: CardInstanceId): Seat | null {
  return getBattlefield(state, id).controller;
}

/** 170.11.a: the battlefield has a unit at it. */
export function isOccupied(state: GameState, id: CardInstanceId): boolean {
  return getBattlefield(state, id).units.length > 0;
}

/** 170.11.b: no player controls the battlefield. */
export function isUncontrolled(state: GameState, id: CardInstanceId): boolean {
  return controllerOf(state, id) === null;
}

/** 170.11.c: the battlefield is unoccupied and uncontrolled. */
export function isOpen(state: GameState, id: CardInstanceId): boolean {
  return !isOccupied(state, id) && isUncontrolled(state, id);
}

/**
 * 355.2.a: by default a unit is played to its controller's Base or to a
 * battlefield they control, in battlefield order.
 */
export function validUnitPlayLocations(state: GameState, seat: Seat): Location[] {
  return [
    { kind: "base", seat },
    ...state.battlefields
      .filter((bf) => bf.controller === seat)
      .map((bf): Location => ({ kind: "battlefield", id: bf.card })),
  ];
}

/** 343.1: the turn is in a Showdown State (a Showdown or Combat is ongoing); else Neutral (343.2). */
export function isShowdownState(state: GameState): boolean {
  return state.showdown !== null;
}

/** The Combat ongoing at battlefield `bf` (461–468), or null if there is none there. */
export function combatAt(state: GameState, bf: CardInstanceId): CombatState | null {
  return state.showdown?.battlefield === bf ? state.showdown.combat : null;
}
