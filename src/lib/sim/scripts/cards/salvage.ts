import type { CardScript } from "../schema";

/** "[Action]. You may kill up to one gear. Draw 1." */
export const SALVAGE: CardScript = {
  name: "Salvage",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      // "Up to one" is chosen as it is played (355.5); none is the "may not".
      { kind: "choose", filter: { type: "gear" }, count: { upTo: 1 }, bind: "gear" },
      { kind: "kill", target: { bound: "gear" } },
      { kind: "draw", amount: 1 },
    ],
  },
};
