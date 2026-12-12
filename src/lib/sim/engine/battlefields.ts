/**
 * Putting units at Locations and the Contested status (190.3.a, 197–200).
 */

import type { Draft } from "immer";
import { markCleanup } from "./cleanup";
import { ConservationError } from "./errors";
import { battlefieldIndex } from "./query";
import type { CardInstanceId, GameState, Location, Seat } from "./types";
import { isBoardZone, locateCard, moveCard, type MoveOptions } from "./zones";

/**
 * 190.3.a.1: a unit of `seat` arriving at a battlefield applies Contested if
 * the battlefield is not Contested yet and `seat` does not control it. Returns
 * whether it applied. 190.3.a.2 (a unit changing controller there) is not
 * handled yet: whatever changes a unit's controller (Phase 2/3) must call this.
 */
export function applyContested(draft: Draft<GameState>, battlefield: number, seat: Seat): boolean {
  const bf = draft.battlefields[battlefield]!;
  if (bf.contestedBy !== null || bf.controller === seat) return false;
  bf.contestedBy = seat;
  return true;
}

/**
 * Put a unit at `loc` (its Base or a battlefield) inside a reducer's draft and
 * return its id afterwards (a new one when it comes from a non-board zone,
 * 124). At a battlefield it applies Contested (190.3.a.1). It marks a Cleanup:
 * `boardChange` when the unit enters the board (319.6), `moveCompleted`
 * otherwise (319.8). The caller checks that the card is a unit and that the
 * location is valid (355.2); a bad call is an engine bug and throws.
 *
 * `options.controller` sets who controls the unit afterwards (191: the player
 * who plays it); a Base only takes units its player controls (107.1.c).
 */
export function placeUnit(
  draft: Draft<GameState>,
  unitId: CardInstanceId,
  loc: Location,
  options: MoveOptions = {},
): CardInstanceId {
  const from = locateCard(draft as GameState, unitId);
  if (!from) throw new ConservationError(`placeUnit: unknown card ${unitId}`);
  const onBoard = from.zone === "battlefieldCard" || isBoardZone(from.zone);

  let placed: CardInstanceId;
  if (loc.kind === "base") {
    placed = moveCard(draft, unitId, { zone: "base", seat: loc.seat }, options);
  } else {
    const index = battlefieldIndex(draft as GameState, loc.id);
    if (index < 0) throw new ConservationError(`placeUnit: no battlefield ${loc.id}`);
    placed = moveCard(
      draft,
      unitId,
      { zone: "battlefield", battlefield: index, slot: "units" },
      options,
    );
    applyContested(draft, index, draft.cards[placed]!.controller);
  }
  markCleanup(draft, onBoard ? "moveCompleted" : "boardChange");
  return placed;
}
