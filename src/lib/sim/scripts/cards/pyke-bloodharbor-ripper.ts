import type { CardScript } from "../schema";

/**
 * ":rb_energy_1:, :rb_exhaust:: Return a friendly unit at a battlefield to its
 * owner's hand. Play a Gold gear token exhausted."
 */
export const PYKE_BLOODHARBOR_RIPPER: CardScript = {
  name: "Pyke - Bloodharbor Ripper",
  abilities: [
    {
      id: "returnUnitPlayGold",
      kind: "activated",
      cost: { energy: 1, exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly", location: "battlefield" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "returnToHand", target: { bound: "unit" } },
          { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
        ],
      },
    },
  ],
};
