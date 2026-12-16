import type { CardScript } from "../schema";

const banishAndPermit = {
  kind: "sequence" as const,
  steps: [
    { kind: "look" as const, amount: 1, bind: "top" },
    { kind: "banish" as const, target: { bound: "top" }, bind: "banished" },
    {
      kind: "createDelayed" as const,
      delayed: {
        window: { duration: "untilYourNextEndingPhase" as const },
        ability: {
          id: "mayPlayBanished",
          kind: "passive" as const,
          effects: [
            {
              affects: { bound: "banished" },
              op: { kind: "permission" as const, fromZone: "banishment" as const },
              duration: "thisTurn" as const,
            },
          ],
        },
      },
    },
  ],
};

/**
 * "The first time I move each turn, [Add] :rb_energy_1: :rb_rune_rainbow:.
 * The second time I move each turn, banish the top card of your Main Deck.
 * Until your next Ending Phase, you may play that card."
 */
export const AKALI_BRASH: CardScript = {
  name: "Akali - Brash",
  abilities: [
    {
      id: "firstMoveAdd",
      kind: "triggered",
      trigger: {
        event: "unitMoved",
        filter: { self: true },
        condition: {
          kind: "movedTimesThisTurn",
          compare: { op: "eq", value: 1 },
        },
      },
      effect: { kind: "add", energy: 1, power: ["A"] },
    },
    {
      id: "secondMoveBanish",
      kind: "triggered",
      trigger: {
        event: "unitMoved",
        filter: { self: true },
        condition: {
          kind: "movedTimesThisTurn",
          compare: { op: "eq", value: 2 },
        },
      },
      effect: banishAndPermit,
    },
  ],
};
