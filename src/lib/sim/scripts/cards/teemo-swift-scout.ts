import type { CardScript } from "../schema";

/**
 * "You may pay [1] to hide a card with [Hidden] instead of [rainbow].
 * [1], [exhaust]: Put a Teemo unit you own into your hand from your Champion
 * Zone or the board."
 */
export const TEEMO_SWIFT_SCOUT: CardScript = {
  name: "Teemo - Swift Scout",
  abilities: [
    {
      id: "cheaperHide",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: { kind: "hideCost", alternative: { energy: 1 } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "returnTeemo",
      kind: "activated",
      cost: { energy: 1, exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: {
              owner: "friendly",
              tags: ["Teemo"],
              anyOf: [
                { type: "unit", zone: "board" },
                { type: "unit", zone: "championZone" },
              ],
            },
            count: { exact: 1 },
            bind: "teemo",
          },
          { kind: "returnToHand", target: { bound: "teemo" } },
        ],
      },
    },
  ],
};
