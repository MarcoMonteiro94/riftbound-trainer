import type { CardScript } from "../schema";

/** "[Action]. [Repeat] [2]. Stun an attacking unit." */
export const THWONK: CardScript = {
  name: "Thwonk!",
  abilities: [],
  keywords: [{ id: "repeat", value: { energy: 2 } }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", role: "attacker" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "stun", target: { bound: "unit" } },
    ],
  },
};
