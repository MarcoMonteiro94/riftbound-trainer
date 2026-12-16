export * from "../lot-343/helpers";

import type { CardDefinition, CardInstanceId, Seat, Step } from "@/lib/sim/engine";
import type { Game } from "../lot-343/helpers";

/** A unit with explicit Might, domains and tags for staged boards. */
export const unitDef = (
  id: string,
  might: number,
  extra: Partial<CardDefinition> = {},
): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might,
  tags: [],
  ...extra,
});

/** A gear (Equipment when `equipment` is true). */
export const gearDef = (
  id: string,
  extra: Partial<CardDefinition> = {},
  equipment = false,
): CardDefinition => ({
  id,
  name: id,
  type: "gear",
  domains: ["mind"],
  energyCost: 0,
  powerCost: [],
  tags: equipment ? ["Equipment"] : [],
  ...extra,
});

/** A spell definition plus the script that gives it `effect`. */
export function probeSpell(
  id: string,
  name: string,
  effect: Step,
  extra: Partial<CardDefinition> = {},
): { def: CardDefinition; script: { name: string; abilities: []; effect: Step } } {
  return {
    def: {
      id,
      name,
      type: "spell",
      domains: ["fury"],
      energyCost: 0,
      powerCost: [],
      tags: [],
      ...extra,
    },
    script: { name, abilities: [], effect },
  };
}

/** Marks a card instance on the board exhausted or ready. */
export function setExhausted(game: Game, id: CardInstanceId, exhausted: boolean) {
  game.edit((draft) => {
    draft.cards[id]!.exhausted = exhausted;
  });
}

/** Makes `seat` the Turn Player with Priority in their Main Phase. */
export function giveTurn(game: Game, seat: Seat) {
  game.edit((draft) => {
    draft.turn.turnPlayer = seat;
    draft.chain.priority = seat;
    draft.turn.phase = "main";
  });
}
