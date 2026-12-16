import type { CardScript } from "../schema";

/**
 * "[Empower] [6][Chaos][Chaos]. When I become [Empowered], choose an opponent.
 * They [Burn 3]. Then you may do this: Choose a unit in their trash and play
 * it, ignoring its cost."
 */
export const KHAROX: CardScript = {
  name: "Kharox",
  abilities: [
    {
      id: "onEmpoweredBurnAndPlay",
      kind: "triggered",
      trigger: { event: "becameEmpowered", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choosePlayer", among: "opponent", bind: "opp" },
          { kind: "burn", who: { boundPlayer: { bound: "opp" } }, amount: 3 },
          {
            kind: "may",
            step: {
              kind: "playCardFrom",
              from: "trash",
              who: { boundPlayer: { bound: "opp" } },
              actor: "you",
              filter: { type: "unit" },
              cost: { ignore: { all: true } },
              location: "base",
            },
          },
        ],
      },
    },
  ],
  keywords: [{ id: "empower", value: { energy: 6, power: ["chaos", "chaos"] } }],
};
