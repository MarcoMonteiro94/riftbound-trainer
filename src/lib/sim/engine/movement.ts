/**
 * Board primitives: Moving units between Locations (447–455), moving gear by
 * an effect (421) and changing a permanent's controller (191, 190.3.a.2). No
 * intent here; the Standard Move intent (cost, timing, Priority) and Moves by
 * keyword build on these.
 *
 * A Move between Locations of the board keeps the object (124): same id,
 * damage and statuses. A Move is instantaneous and does not use the chain
 * (421, 447).
 */

import type { Draft } from "immer";
import type { EngineRules } from "./chain";
import { perform } from "./replacement";
import { applyContested } from "./battlefields";
import { markCleanup } from "./cleanup";
import { ConservationError } from "./errors";
import { battlefieldIndex, locationOf } from "./query";
import type {
  CardDefinitionMap,
  CardInstanceId,
  GameEvent,
  GameState,
  Location,
  Seat,
} from "./types";
import { detachCard, locateCard, moveAttachmentsWith, moveCard } from "./zones";

/** Who asked for the Move: a player's Standard Move (448) or an effect. */
export type MoveCause = "standard" | "effect";

export interface MoveUnitsOptions {
  readonly cause: MoveCause;
  /** Who caused the Move ("an opponent moves"); defaults to each moved unit's controller. */
  readonly by?: Seat;
  readonly defs?: CardDefinitionMap;
  readonly rules?: EngineRules;
}

export interface MoveUnitsResult {
  /** Units that Moved to the destination. */
  readonly moved: readonly CardInstanceId[];
  /**
   * Units recalled to their controller's Base instead (449.2.c), including
   * one that was already there and stayed (no event for it).
   */
  readonly recalled: readonly CardInstanceId[];
}

function sameLocation(a: Location, b: Location): boolean {
  return a.kind === "base"
    ? b.kind === "base" && a.seat === b.seat
    : b.kind === "battlefield" && a.id === b.id;
}

/**
 * Whether `seat`'s unit cannot be at `destination` (449.2.c): another
 * player's Base (107.1.c), or a battlefield with units of 2 other players
 * (451.2). The units being moved do not count, since they are leaving.
 */
function forbiddenFor(
  state: GameState,
  seat: Seat,
  destination: Location,
  bfIndex: number,
  moving: ReadonlySet<CardInstanceId>,
): boolean {
  if (destination.kind === "base") return destination.seat !== seat;
  const others = new Set<Seat>();
  for (const unit of state.battlefields[bfIndex]!.units) {
    if (moving.has(unit)) continue;
    const controller = state.cards[unit]!.controller;
    if (controller !== seat) others.add(controller);
  }
  return others.size >= 2;
}

/**
 * Move `unitIds` to `destination`, all at once (144.3: one Destination),
 * inside a reducer's draft. Each unit must be a unit on the board (its Base
 * or a battlefield) and not already at the destination; the caller checks
 * that they are units and that the Move is allowed (cost, timing). A bad call
 * is an engine bug and throws.
 *
 * A unit that could not be at the destination (449.2.c: another player's
 * Base, or 451.2: a battlefield with units of 2 other players) is recalled
 * to its controller's Base instead, with a `recalled` event and no
 * `unitMoved` (a recall is not a Move, 460). The units that did Move get a
 * `unitMoved` each; at a battlefield the destination gets Contested by the
 * first of them whose controller does not control it (452; once Contested,
 * it stays with that player). When anything changed it
 * marks one Cleanup `moveCompleted` (319.8, 455).
 */
export function moveUnits(
  draft: Draft<GameState>,
  unitIds: readonly CardInstanceId[],
  destination: Location,
  options: MoveUnitsOptions,
  events?: GameEvent[],
): MoveUnitsResult {
  const plan = planMove(draft, unitIds, destination);
  if (options.rules === undefined) {
    return executeMovePlan(draft, plan, destination, events, options.by);
  }
  const moved: CardInstanceId[] = [];
  const recalled: CardInstanceId[] = [];
  for (const { unit, seat } of plan) {
    const executed = perform(
      draft,
      { kind: "move", unit, destination, cause: options.cause, by: options.by ?? seat },
      { rules: options.rules, defs: options.defs, events },
    );
    for (const result of executed) {
      if (result.event.kind !== "move") continue;
      moved.push(...result.cards);
      recalled.push(...(result.recalled ?? []));
    }
  }
  return { moved, recalled };
}

function planMove(state: GameState, unitIds: readonly CardInstanceId[], destination: Location) {
  const moving = new Set(unitIds);
  if (moving.size !== unitIds.length) {
    throw new ConservationError(`moveUnits: repeated unit in ${unitIds.join(", ")}`);
  }
  const bfIndex = destination.kind === "battlefield" ? battlefieldIndex(state, destination.id) : -1;
  if (destination.kind === "battlefield" && bfIndex < 0) {
    throw new ConservationError(`moveUnits: no battlefield ${destination.id}`);
  }

  // Validate every unit and decide its fate against the state before the Move.
  const plan = unitIds.map((unit) => {
    const where = locateCard(state, unit);
    const from = locationOf(state, unit);
    if (!from || (where?.zone === "battlefield" && where.slot !== "units")) {
      throw new ConservationError(`moveUnits: ${unit} is not a unit on the board`);
    }
    if (sameLocation(from, destination)) {
      throw new ConservationError(`moveUnits: ${unit} is already at its destination`);
    }
    const seat = state.cards[unit]!.controller;
    return { unit, from, seat, recall: forbiddenFor(state, seat, destination, bfIndex, moving) };
  });
  return plan;
}

function executeMovePlan(
  draft: Draft<GameState>,
  plan: ReturnType<typeof planMove>,
  destination: Location,
  events?: GameEvent[],
  by?: Seat,
): MoveUnitsResult {
  const bfIndex = destination.kind === "battlefield" ? battlefieldIndex(draft, destination.id) : -1;
  const moved: CardInstanceId[] = [];
  const recalled: CardInstanceId[] = [];
  for (const { unit, from, seat, recall } of plan) {
    if (recall) {
      recalled.push(unit);
      // 449.2.c: recalled instead; one already in its Base stays there.
      if (from.kind === "base" && from.seat === seat) continue;
      // 718.5.c: an Attached card moved by an effect leaves its Top-Most Card
      // first (an Attached card cannot move on its own).
      if (draft.cards[unit]?.attachedTo !== undefined) detachCard(draft, unit);
      moveCard(draft, unit, { zone: "base", seat });
      moveAttachmentsWith(draft, unit);
      events?.push({ kind: "recalled", card: unit, seat });
      continue;
    }
    if (draft.cards[unit]?.attachedTo !== undefined) detachCard(draft, unit);
    moveCard(
      draft,
      unit,
      destination.kind === "base"
        ? { zone: "base", seat: destination.seat }
        : { zone: "battlefield", battlefield: bfIndex, slot: "units" },
    );
    // 718.5.c: the Attached cards go with the unit.
    moveAttachmentsWith(draft, unit);
    // How many times this unit Moved in the current turn (Yasuo - Windrider).
    const movedCard = draft.cards[unit]!;
    movedCard.movesThisTurn = (movedCard.movesThisTurn ?? 0) + 1;
    events?.push({ kind: "unitMoved", unit, from, to: destination, by: by ?? seat });
    moved.push(unit);
  }

  // 452: each arriving unit applies Contested if it is not Contested yet, so
  // the first unit whose controller does not control it sets `contestedBy`.
  if (bfIndex >= 0) {
    for (const unit of moved) applyContested(draft, bfIndex, draft.cards[unit]!.controller);
  }
  if (moved.length > 0 || recalled.length > 0) markCleanup(draft, "moveCompleted");
  return { moved, recalled };
}

export interface MoveGearsOptions {
  readonly cause: MoveCause;
  /** Who caused the Move; defaults to each gear's controller. */
  readonly by?: Seat;
  readonly defs?: CardDefinitionMap;
}

export interface MoveGearsResult {
  /** Gears that Moved to the destination. */
  readonly moved: readonly CardInstanceId[];
}

/**
 * Move `gearIds` between Locations of the board (421: an effect moves a gear).
 * A Move keeps the object (124): same id, damage and statuses. An attached
 * gear is detached from its top first (an attached card does not move on its
 * own, 718.5.c). A gear can only enter its controller's Base; the caller checks
 * that the Move is allowed (cost, timing). A bad call is an engine bug and
 * throws.
 */
export function moveGears(
  draft: Draft<GameState>,
  gearIds: readonly CardInstanceId[],
  destination: Location,
  options: MoveGearsOptions,
  events?: GameEvent[],
): MoveGearsResult {
  const moving = new Set(gearIds);
  if (moving.size !== gearIds.length) {
    throw new ConservationError(`moveGears: repeated gear in ${gearIds.join(", ")}`);
  }
  const state = draft as GameState;
  const bfIndex = destination.kind === "battlefield" ? battlefieldIndex(state, destination.id) : -1;
  if (destination.kind === "battlefield" && bfIndex < 0) {
    throw new ConservationError(`moveGears: no battlefield ${destination.id}`);
  }
  const plan = gearIds.map((gear) => {
    const where = locateCard(state, gear);
    const from = locationOf(state, gear);
    const def =
      state.cards[gear] === undefined ? undefined : options.defs?.[state.cards[gear]!.defId];
    if (options.defs !== undefined && def?.type !== "gear") {
      throw new ConservationError(`moveGears: ${gear} is not a gear`);
    }
    if (!from || (where?.zone === "battlefield" && where.slot !== "gear")) {
      throw new ConservationError(`moveGears: ${gear} is not a gear on the board`);
    }
    if (sameLocation(from, destination)) {
      throw new ConservationError(`moveGears: ${gear} is already at its destination`);
    }
    const seat = state.cards[gear]!.controller;
    if (destination.kind === "base" && destination.seat !== seat) {
      throw new ConservationError(
        `moveGears: ${gear} is controlled by ${seat}, not ${destination.seat}`,
      );
    }
    return { gear, from, seat };
  });
  const moved: CardInstanceId[] = [];
  for (const { gear, from, seat } of plan) {
    if (state.cards[gear]?.attachedTo !== undefined) detachCard(draft, gear);
    moveCard(
      draft,
      gear,
      destination.kind === "base"
        ? { zone: "base", seat: destination.seat }
        : { zone: "battlefield", battlefield: bfIndex, slot: "gear" },
    );
    events?.push({ kind: "unitMoved", unit: gear, from, to: destination, by: options.by ?? seat });
    moved.push(gear);
  }
  if (moved.length > 0) markCleanup(draft, "moveCompleted");
  return { moved };
}

/** Execute a Move that survived interception. An earlier replacement in the
 * same action may have removed this unit or sent it to its destination. */
export function executeMove(
  draft: Draft<GameState>,
  unit: CardInstanceId,
  destination: Location,
  events?: GameEvent[],
  by?: Seat,
): MoveUnitsResult {
  const from = locationOf(draft, unit);
  if (!from || sameLocation(from, destination)) return { moved: [], recalled: [] };
  return executeMovePlan(draft, planMove(draft, [unit], destination), destination, events, by);
}

/**
 * Give control of a card in a Base or at a battlefield to
 * `seat` (191), inside a reducer's draft. It emits `controllerChanged` and
 * marks a Cleanup (`statusChange`). A unit at a battlefield applies Contested
 * for its new controller (190.3.a.2). A permanent left in another player's
 * Base is recalled by the Cleanup (323.6). Does nothing when `seat` already
 * controls it. Throws for a card that is not in a Base or at a battlefield;
 * the caller checks that it is a permanent (runes in a Base are not, 161).
 *
 * Controller is a layer-2 trait (479.2.a); this writes it on the instance.
 * A temporary "gain control" also stores a `control` effect (`gainControl`,
 * `dsl/steps/board.ts`) that calls this again when it ends (`layers.ts`).
 */
export function changeController(
  draft: Draft<GameState>,
  cardId: CardInstanceId,
  seat: Seat,
  events?: GameEvent[],
): boolean {
  const where = locateCard(draft as GameState, cardId);
  if (where?.zone !== "base" && where?.zone !== "battlefield") {
    throw new ConservationError(`changeController: ${cardId} is not a permanent on the board`);
  }
  const instance = draft.cards[cardId]!;
  const from = instance.controller;
  if (from === seat) return false;
  instance.controller = seat;
  events?.push({ kind: "controllerChanged", card: cardId, from, to: seat });
  markCleanup(draft, "statusChange");
  if (where.zone === "battlefield" && where.slot === "units") {
    applyContested(draft, where.battlefield, seat);
  }
  return true;
}
