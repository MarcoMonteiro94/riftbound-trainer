/**
 * Card conservation: every instance in `cards` sits in exactly one zone, and
 * every id in a zone is a known instance. It also checks that the Showdown,
 * Combat and Scoring state only names cards where they must be. A violation is
 * an engine bug, so `applyIntent` runs this after each intent outside
 * production.
 */

import { ConservationError } from "./errors";
import { SEATS, type CardInstanceId, type GameState, type Seat } from "./types";
import { isBoardZone, locateCard, type CardLocation } from "./zones";

export function assertConservation(state: GameState): void {
  const seen = new Map<CardInstanceId, string>();
  const visit = (id: CardInstanceId, where: string) => {
    const previous = seen.get(id);
    if (previous !== undefined) {
      throw new ConservationError(`Card ${id} is in two places: ${previous} and ${where}`);
    }
    if (!Object.hasOwn(state.cards, id)) throw new ConservationError(`Orphan id ${id} in ${where}`);
    seen.set(id, where);
  };

  for (const seat of Object.keys(state.players) as Seat[]) {
    const zones = state.players[seat];
    for (const zone of [
      "mainDeck",
      "runeDeck",
      "hand",
      "trash",
      "banishment",
      "base",
      "championZone",
      "legendZone",
      "sideLegends",
      "collection",
    ] as const) {
      for (const id of zones[zone] ?? []) {
        visit(id, `${seat}.${zone}`);
        if (state.cards[id]!.token && !isBoardZone(zone)) {
          throw new ConservationError(`Token ${id} is in ${seat}.${zone}`);
        }
      }
    }
  }
  state.battlefields.forEach((bf, index) => {
    visit(bf.card, `battlefields[${index}]`);
    for (const id of bf.units) visit(id, `battlefields[${index}].units`);
    for (const id of bf.gear) visit(id, `battlefields[${index}].gear`);
    if (bf.replacedCard !== undefined) {
      visit(bf.replacedCard, `battlefields[${index}].replacedCard`);
    }
    if (bf.facedown !== null) visit(bf.facedown, `battlefields[${index}].facedown`);
    for (const id of bf.facedownExtra ?? []) {
      visit(id, `battlefields[${index}].facedownExtra`);
    }
  });
  state.chain.items.forEach((item, index) => {
    // A card item's card sits in the chain zone; an ability's source stays where it is.
    if (item.kind !== "card") return;
    if (item.sourceId === undefined) {
      throw new ConservationError(`Card item ${item.id} at chain[${index}] names no card`);
    }
    visit(item.sourceId, `chain[${index}]`);
  });

  for (const [key, instance] of Object.entries(state.cards)) {
    if (instance.id !== key) {
      throw new ConservationError(`Card keyed ${key} has id ${instance.id}`);
    }
    if (!seen.has(instance.id)) throw new ConservationError(`Card ${key} is in no zone`);
    if (instance.attachedTo !== undefined) {
      const top = state.cards[instance.attachedTo];
      if (top === undefined) {
        throw new ConservationError(
          `Attached card ${key} names unknown Top-Most Card ${instance.attachedTo}`,
        );
      }
      if (!sameAttachedLocation(locateCard(state, instance.id), locateCard(state, top.id))) {
        throw new ConservationError(
          `Attached card ${key} is not at its Top-Most Card ${top.id}'s Location (718.5.c)`,
        );
      }
    }
  }

  assertShowdown(state);
  assertScored(state);
  assertFinalized(state);
}

/**
 * The ongoing Showdown is at a battlefield (343, 462); a Combat exists exactly
 * in a Combat Showdown, between two different players (464, 466.2.c), and
 * designates only units at its battlefield (466.2.c.3).
 */
function assertShowdown(state: GameState): void {
  const showdown = state.showdown;
  if (showdown === null) return;
  const bf = state.battlefields.find((candidate) => candidate.card === showdown.battlefield);
  if (!bf) throw new ConservationError(`Showdown at ${showdown.battlefield}, not a battlefield`);
  if ((showdown.kind === "combat") !== (showdown.combat !== null)) {
    throw new ConservationError(`A ${showdown.kind} Showdown with combat ${showdown.combat}`);
  }
  const combat = showdown.combat;
  if (combat === null) return;
  if (combat.attacker === combat.defender) {
    throw new ConservationError(`${combat.attacker} is both Attacker and Defender`);
  }
  const units = new Set<CardInstanceId>(bf.units);
  for (const unit of Object.keys(combat.designations) as CardInstanceId[]) {
    if (!units.has(unit)) {
      throw new ConservationError(`Designated unit ${unit} is not at ${showdown.battlefield}`);
    }
  }
}

/** 718.5.c: an Attached card shares its Top-Most Card's Location (Base or battlefield). */
function sameAttachedLocation(a: CardLocation | null, b: CardLocation | null): boolean {
  if (a === null || b === null) return false;
  if (a.zone === "base" && b.zone === "base") return a.seat === b.seat;
  if (a.zone === "battlefield" && b.zone === "battlefield") return a.battlefield === b.battlefield;
  return false;
}

/** 472: each player Scores a battlefield at most once per turn. */
function assertScored(state: GameState): void {
  const battlefields = new Set<CardInstanceId>(state.battlefields.map((bf) => bf.card));
  for (const seat of SEATS) {
    const scored = state.scoredThisTurn[seat];
    for (const id of scored) {
      if (!battlefields.has(id))
        throw new ConservationError(`${seat} scored ${id}, not a battlefield`);
    }
    if (new Set(scored).size !== scored.length) {
      throw new ConservationError(`${seat} scored a battlefield twice this turn`);
    }
    const conquered = state.conqueredThisTurn[seat];
    for (const id of conquered) {
      if (!battlefields.has(id))
        throw new ConservationError(`${seat} conquered ${id}, not a battlefield`);
      if (!scored.includes(id))
        throw new ConservationError(`${seat} conquered ${id} without scoring it this turn`);
    }
    if (new Set(conquered).size !== conquered.length) {
      throw new ConservationError(`${seat} conquered a battlefield twice this turn`);
    }
  }
}

/** 812.1.c: the cards Finalized this turn name existing cards outside the hidden zones. */
function assertFinalized(state: GameState): void {
  for (const seat of SEATS) {
    for (const id of state.finalizedThisTurn[seat]) {
      if (id === null) continue;
      if (!Object.hasOwn(state.cards, id)) {
        throw new ConservationError(`${seat} finalized ${id}, an unknown card`);
      }
      const where = locateCard(state, id);
      if (where === null || ["mainDeck", "runeDeck", "hand", "facedown"].includes(where.zone)) {
        throw new ConservationError(`${seat} finalized ${id}, which is in a hidden zone`);
      }
    }
  }
}
