import type { CardScript } from "../schema";

/** "[Hidden]. [Action]. Swap the Might of two units at the same battlefield this turn." */
export const SWITCHEROO: CardScript = {
  name: "Switcheroo",
  abilities: [],
  keywords: [{ id: "hidden" }],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "battlefield" }, count: { exact: 1 }, bind: "field" },
      {
        kind: "choose",
        filter: { type: "unit", at: { bound: "field" } },
        count: { exact: 2 },
        bind: "units",
      },
      { kind: "swapMight", target: { bound: "units" }, duration: "thisTurn" },
    ],
  },
};
