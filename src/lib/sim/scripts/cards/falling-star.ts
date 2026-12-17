import type { CardScript } from "../schema";

/**
 * "Do this 2 times: Deal 3 to a unit. (You can choose different units)."
 * The first target is chosen when the spell is played (355.6). The second is
 * chosen while resolving, after the first deal, so it sees the units that
 * survived and may still name the same unit (the text says "can", not "must").
 */
export const FALLING_STAR: CardScript = {
  name: "Falling Star",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "first" },
      { kind: "deal", target: { bound: "first" }, amount: 3 },
      {
        kind: "choose",
        when: "resolution",
        filter: { type: "unit" },
        count: { exact: 1 },
        bind: "second",
      },
      { kind: "deal", target: { bound: "second" }, amount: 3 },
    ],
  },
};
