import type { CardScript } from "../schema";

/** "I enter ready. :rb_exhaust:: Give a unit +3 :rb_might: this turn." */
export const ARENA_KINGPIN: CardScript = {
  name: "Arena Kingpin",
  abilities: [
    {
      id: "enterReady",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    },
    {
      id: "exhaustGiveMight",
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          { kind: "giveMight", target: { bound: "unit" }, amount: 3, duration: "thisTurn" },
        ],
      },
    },
  ],
};
