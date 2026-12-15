import type { CardScript } from "../schema";

/**
 * "[Empower] [3][R]. [Action][>] :rb_exhaust:: If it's your turn, move a
 * friendly unit in a showdown to base and if I'm [Empowered], ready it."
 */
export const AKALI_ROGUE_ASSASSIN: CardScript = {
  name: "Akali - Rogue Assassin",
  abilities: [
    {
      id: "moveFromShowdown",
      kind: "activated",
      keywords: [{ id: "action" }],
      cost: { exhaustSelf: true },
      effect: {
        kind: "if",
        condition: { kind: "turn", whose: "yours" },
        then: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: "unit", controller: "friendly", inShowdown: true },
              count: { exact: 1 },
              bind: "unit",
            },
            { kind: "move", units: { bound: "unit" }, to: "base" },
            {
              kind: "if",
              condition: { kind: "sourceEmpowered" },
              then: { kind: "ready", target: { bound: "unit" } },
            },
          ],
        },
      },
    },
  ],
  keywords: [{ id: "empower", value: { energy: 3, power: ["A"] } }],
};
