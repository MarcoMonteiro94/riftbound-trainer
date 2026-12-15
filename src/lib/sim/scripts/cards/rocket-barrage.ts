import type { CardScript } from "../schema";

/**
 * "[Repeat] :rb_energy_4::rb_rune_mind:. Choose one — Deal 4 to a unit in a
 * base. / Kill a gear."
 */
export const ROCKET_BARRAGE: CardScript = {
  name: "Rocket Barrage",
  abilities: [],
  keywords: [{ id: "repeat", value: { energy: 4, power: ["mind"] } }],
  effect: {
    kind: "chooseMode",
    count: 1,
    modes: [
      {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", location: "base" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "deal", target: { bound: "unit" }, amount: 4 },
        ],
      },
      {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "gear" }, count: { exact: 1 }, bind: "gear" },
          { kind: "kill", target: { bound: "gear" } },
        ],
      },
    ],
  },
};
