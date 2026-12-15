import type { CardScript } from "../schema";

/**
 * "[Reaction]. Choose a spell with Energy cost no more than :rb_energy_4:. You
 * may pay :rb_rune_rainbow:. If you do, gain control of it and you may make new
 * choices for it. Otherwise, counter it."
 */
export const REBUTTAL: CardScript = {
  name: "Rebuttal",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "spell", cost: { op: "lte", value: 4 } },
        count: { exact: 1 },
        bind: "spell",
      },
      {
        kind: "payToDo",
        cost: { power: ["A"] },
        step: { kind: "gainControl", target: { bound: "spell" } },
      },
      {
        kind: "ifYouDid",
        then: { kind: "newChoices", target: { bound: "spell" } },
        else: { kind: "counter", target: { bound: "spell" } },
      },
    ],
  },
};
