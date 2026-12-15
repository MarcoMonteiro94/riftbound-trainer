import type { CardScript } from "../schema";

/** "Kill a gear. [Flow] :rb_energy_4::rb_rune_fury:" */
export const BRITTLE_STEEL: CardScript = {
  name: "Brittle Steel",
  abilities: [],
  keywords: [{ id: "flow", value: { energy: 4, power: ["fury"] } }],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "gear" }, count: { exact: 1 }, bind: "gear" },
      { kind: "kill", target: { bound: "gear" } },
    ],
  },
};
