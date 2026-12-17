/**
 * Putting units at Locations and the Contested status (190.3.a, 197–200).
 */

import type { Draft } from "immer";
import { markCleanup } from "./cleanup";
import { ConservationError } from "./errors";
import { battlefieldIndex } from "./query";
import { tokenDefinitionId, type BattlefieldTokenName } from "./dsl/token";
import { SEATS, type CardInstanceId, type GameState, type Location, type Seat } from "./types";
import { isBoardZone, locateCard, mintInstanceId, moveCard, type MoveOptions } from "./zones";

/**
 * 190.3.a.1: a unit of `seat` arriving at a battlefield applies Contested if
 * the battlefield is not Contested yet and `seat` does not control it. Returns
 * whether it applied. Also 190.3.a.2: a unit that changes controller there
 * applies it for its new controller (`changeController` in movement.ts).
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

/**
 * 170: a new battlefield token enters the Battlefield Zone, uncontrolled and
 * open, owned by `owner`. Returns the new battlefield card's id.
 */
function newBattlefieldToken(
  draft: Draft<GameState>,
  token: BattlefieldTokenName,
  owner: Seat,
): CardInstanceId {
  const id = mintInstanceId(draft);
  draft.cards[id] = {
    id,
    defId: tokenDefinitionId(token),
    owner,
    controller: owner,
    token: true,
    exhausted: false,
    damage: 0,
    damageBy: {},
    lastDamage: null,
    timestamp: draft.nextTimestamp++,
  };
  draft.battlefields.push({
    card: id,
    owner,
    controller: null,
    contestedBy: null,
    units: [],
    gear: [],
    facedown: null,
    staged: { showdown: false, combat: false },
  });
  markCleanup(draft, "boardChange");
  return id;
}

/**
 * Add the battlefield token `token` to the board (170), or return the one
 * already there when `ifAbsent` is true. Binds the battlefield card's id.
 */
export function addBattlefieldToken(
  draft: Draft<GameState>,
  token: BattlefieldTokenName,
  owner: Seat,
  options: { readonly ifAbsent?: boolean } = {},
): { readonly card: CardInstanceId; readonly added: boolean } {
  if (options.ifAbsent === true) {
    const existing = draft.battlefields.find(
      (bf) => draft.cards[bf.card]?.defId === tokenDefinitionId(token),
    );
    if (existing !== undefined) return { card: existing.card, added: false };
  }
  return { card: newBattlefieldToken(draft, token, owner), added: true };
}

/** The Score records, ongoing Showdown and pending effects follow a battlefield card swapped for another. */
function followBattlefieldCard(draft: Draft<GameState>, old: CardInstanceId, id: CardInstanceId) {
  for (const seat of SEATS) {
    const scored = draft.scoredThisTurn[seat];
    if (scored.includes(old)) {
      draft.scoredThisTurn[seat] = [...new Set(scored.map((card) => (card === old ? id : card)))];
    }
    const conquered = draft.conqueredThisTurn[seat];
    if (conquered.includes(old)) {
      draft.conqueredThisTurn[seat] = [
        ...new Set(conquered.map((card) => (card === old ? id : card))),
      ];
    }
  }
  if (draft.showdown?.battlefield === old) draft.showdown.battlefield = id;
  for (const trigger of draft.pendingTriggers) {
    if (trigger.eventBattlefield === old) trigger.eventBattlefield = id;
  }
  for (const item of draft.chain.items) {
    if (item.frame?.eventBattlefield === old) item.frame.eventBattlefield = id;
  }
}

/**
 * Brush: "replace this with the battlefield it replaced". The token battlefield
 * `battlefield` ceases to exist and the card kept in `replacedCard` takes its
 * place, with the units, gear, control and Facedown Zone unchanged. Returns the
 * restored card, or null when `battlefield` replaced nothing.
 */
export function restoreReplacedBattlefield(
  draft: Draft<GameState>,
  battlefield: CardInstanceId,
): CardInstanceId | null {
  const bf = draft.battlefields.find((candidate) => candidate.card === battlefield);
  if (bf === undefined || bf.replacedCard === undefined) return null;
  const restored = bf.replacedCard;
  if (draft.cards[restored] === undefined) return null;
  bf.card = restored;
  delete bf.replacedCard;
  followBattlefieldCard(draft, battlefield, restored);
  if (draft.cards[battlefield]?.token === true) delete draft.cards[battlefield];
  markCleanup(draft, "boardChange");
  return restored;
}

/**
 * Replace the battlefield `battlefield` with the battlefield token `token`
 * (Ivern's Brush): the units, gear, Facedown Zone, control and Staged state
 * stay at the same battlefield index (170, 190). The replaced card is kept in
 * `BattlefieldState.replacedCard` (a non-token) or ceases to exist (a token);
 * the Score records and the ongoing Showdown follow the new battlefield id.
 * Returns the new card id, or null when `battlefield` is not a battlefield.
 */
export function replaceBattlefieldWithToken(
  draft: Draft<GameState>,
  battlefield: CardInstanceId,
  token: BattlefieldTokenName,
): CardInstanceId | null {
  const index = draft.battlefields.findIndex((bf) => bf.card === battlefield);
  if (index < 0) return null;
  const bf = draft.battlefields[index]!;
  const old = bf.card;
  const oldCard = draft.cards[old];
  const replaced = bf.replacedCard ?? (oldCard?.token === true ? undefined : old);
  const id = mintInstanceId(draft);
  draft.cards[id] = {
    id,
    defId: tokenDefinitionId(token),
    owner: bf.owner,
    controller: bf.owner,
    token: true,
    exhausted: false,
    damage: 0,
    damageBy: {},
    lastDamage: null,
    timestamp: draft.nextTimestamp++,
  };
  bf.card = id;
  if (replaced === undefined) delete bf.replacedCard;
  else bf.replacedCard = replaced;
  followBattlefieldCard(draft, old, id);
  if (oldCard?.token === true) delete draft.cards[old];
  markCleanup(draft, "boardChange");
  return id;
}

/** [United]: the seats with 2+ units at `battlefield` right now. */
export function unitedSeatsAt(state: GameState, battlefield: CardInstanceId): Seat[] {
  const bf = state.battlefields.find((candidate) => candidate.card === battlefield);
  if (bf === undefined) return [];
  return SEATS.filter(
    (seat) => bf.units.filter((unit) => state.cards[unit]?.controller === seat).length >= 2,
  );
}
