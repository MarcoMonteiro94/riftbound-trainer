/**
 * UI helpers derived from a seat's legal intents: which cards can be played,
 * where, and which units can move. Pure functions over `legalIntents`, so the
 * UI never re-derives a rule the engine already checked.
 */

import {
  cardInstanceId,
  type CardInstanceId,
  type IntentInput,
  type Location,
  type PlayLocation,
  type Seat,
} from "@/lib/sim/engine";

export type PlayCardInput = Extract<IntentInput, { type: "playCard" }>;
export type StandardMoveInput = Extract<IntentInput, { type: "standardMove" }>;
export type ActivateAbilityInput = Extract<IntentInput, { type: "activateAbility" }>;

const isPlay = (intent: IntentInput): intent is PlayCardInput => intent.type === "playCard";
const isMove = (intent: IntentInput): intent is StandardMoveInput => intent.type === "standardMove";
const isAbility = (intent: IntentInput): intent is ActivateAbilityInput =>
  intent.type === "activateAbility";

/** The Equip keyword's derived activated ability id (`equipAbilities`, 818). */
const isEquipAbility = (intent: ActivateAbilityInput) => intent.abilityId.startsWith("kw:equip:");

/** Each board card with a legal Equip activation, once, in intent order. */
export function equipableCards(intents: readonly IntentInput[]): CardInstanceId[] {
  return [
    ...new Set(
      intents
        .filter(isAbility)
        .filter(isEquipAbility)
        .map((intent) => intent.sourceId),
    ),
  ].map(cardInstanceId);
}

/** The legal Equip intent for `sourceId` (the first Base Cost that can be paid), or undefined. */
export function equipIntentFor(
  intents: readonly IntentInput[],
  sourceId: CardInstanceId,
): ActivateAbilityInput | undefined {
  return intents
    .filter(isAbility)
    .find((intent) => intent.sourceId === sourceId && isEquipAbility(intent));
}

/** A stable key for a Location, to drop the same place named twice. */
function locationKey(location: PlayLocation | Location): string {
  return location.kind === "battlefield"
    ? `battlefield:${location.id}`
    : `base:${location.seat ?? ""}`;
}

function uniqueLocations<T extends PlayLocation | Location>(locations: readonly T[]): T[] {
  const seen = new Set<string>();
  return locations.filter((location) => {
    const key = locationKey(location);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Each card with at least one legal `playCard`, once, in intent order. */
export function playableCards(intents: readonly IntentInput[]): CardInstanceId[] {
  return [...new Set(intents.filter(isPlay).map((intent) => intent.cardId))].map(cardInstanceId);
}

/**
 * The locations of `cardId`'s legal `playCard` intents, each once, in intent
 * order. Empty for a card played without a location (gear, spells) or with no
 * legal play.
 */
export function legalLocationsFor(
  intents: readonly IntentInput[],
  cardId: CardInstanceId,
): PlayLocation[] {
  return uniqueLocations(
    intents
      .filter(isPlay)
      .flatMap((intent) =>
        intent.cardId === cardId && intent.location ? [intent.location as PlayLocation] : [],
      ),
  );
}

/**
 * The legal `playCard` intent (with its payment) that plays `cardId` at
 * `location`, or without one for a card played without a location; undefined
 * when that play is not legal.
 */
export function playIntentFor(
  intents: readonly IntentInput[],
  cardId: CardInstanceId,
  location?: PlayLocation,
): PlayCardInput | undefined {
  return intents
    .filter(isPlay)
    .find(
      (intent) =>
        intent.cardId === cardId &&
        (location === undefined
          ? intent.location === undefined
          : intent.location !== undefined &&
            locationKey(intent.location as PlayLocation) === locationKey(location)),
    );
}

/** Each unit named by a legal `standardMove`, once, in intent order. */
export function movableUnits(intents: readonly IntentInput[]): CardInstanceId[] {
  return [...new Set(intents.filter(isMove).flatMap((intent) => intent.unitIds))].map(
    cardInstanceId,
  );
}

/** The destinations of `unitId`'s legal single-unit `standardMove` intents, each once. */
export function moveDestinationsFor(
  intents: readonly IntentInput[],
  unitId: CardInstanceId,
): Location[] {
  return uniqueLocations(
    intents
      .filter(isMove)
      .flatMap((intent) =>
        intent.unitIds.length === 1 && intent.unitIds[0] === unitId
          ? [intent.destination as Location]
          : [],
      ),
  );
}

const locationOf = (location: Location) => locationKey(location);

/**
 * The destinations every unit of `unitIds` may Standard Move to, in the order
 * of the first unit's: a group goes to one Destination, each unit from its own
 * Origin (144.3), so a destination is legal for the group when it is legal for
 * each unit. Empty for an empty group.
 */
export function groupMoveDestinations(
  intents: readonly IntentInput[],
  unitIds: readonly CardInstanceId[],
): Location[] {
  const [first, ...rest] = unitIds;
  if (first === undefined) return [];
  const others = rest.map(
    (unit) => new Set(moveDestinationsFor(intents, unit).map((location) => locationOf(location))),
  );
  return moveDestinationsFor(intents, first).filter((location) =>
    others.every((keys) => keys.has(locationOf(location))),
  );
}

/**
 * The `standardMove` that moves `unitIds` to `destination`, or null when
 * `groupMoveDestinations` does not offer it. The engine still checks it on
 * dispatch.
 */
export function moveIntentFor(
  intents: readonly IntentInput[],
  seat: Seat,
  unitIds: readonly CardInstanceId[],
  destination: Location,
): StandardMoveInput | null {
  const legal = groupMoveDestinations(intents, unitIds).some(
    (location) => locationOf(location) === locationOf(destination),
  );
  return legal ? { type: "standardMove", seat, unitIds: [...unitIds], destination } : null;
}
