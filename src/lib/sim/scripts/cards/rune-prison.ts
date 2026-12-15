import type { CardScript } from "../schema";

/** "[Action]. Stun a unit." [Action] comes from the printed card. */
export const RUNE_PRISON: CardScript = {
  name: "Rune Prison",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "stun", target: { bound: "unit" } },
    ],
  },
};
