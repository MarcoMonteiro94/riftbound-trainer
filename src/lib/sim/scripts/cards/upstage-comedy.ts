import type { CardScript } from "../schema";

/** "[Repeat] :rb_energy_2: (You may pay the additional cost to repeat this spell's effect.) Ready a unit." */
export const UPSTAGE_COMEDY: CardScript = {
  name: "Upstage Comedy",
  abilities: [],
  keywords: [{ id: "repeat", value: { energy: 2 } }],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "ready", target: { bound: "unit" } },
    ],
  },
};
