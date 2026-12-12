/**
 * Card conservation: every instance in `cards` sits in exactly one zone, and
 * every id in a zone is a known instance. A violation is an engine bug, so
 * `applyIntent` runs this after each intent outside production.
 */

import { ConservationError } from "./errors";
import type { CardInstanceId, GameState, Seat } from "./types";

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
    ] as const) {
      for (const id of zones[zone]) visit(id, `${seat}.${zone}`);
    }
  }
  state.battlefields.forEach((bf, index) => {
    visit(bf.card, `battlefields[${index}]`);
    for (const id of bf.units) visit(id, `battlefields[${index}].units`);
    for (const id of bf.gear) visit(id, `battlefields[${index}].gear`);
    if (bf.facedown !== null) visit(bf.facedown, `battlefields[${index}].facedown`);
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
  }
}
