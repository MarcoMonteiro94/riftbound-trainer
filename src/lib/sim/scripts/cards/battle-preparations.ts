import type { CardScript } from "../schema";

/**
 * "[Reaction]. [Show Off] a gear. Give a unit +2 :rb_might: this turn. If you
 * showed off, ready up to 2 runes."
 */
export const BATTLE_PREPARATIONS: CardScript = {
  name: "Battle Preparations",
  abilities: [],
  keywords: [
    { id: "reaction" },
    { id: "showOff", showOff: { filter: { type: "gear" }, count: 1 } },
  ],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "giveMight", target: { bound: "unit" }, amount: 2, duration: "thisTurn" },
      {
        kind: "if",
        condition: { kind: "bound", bound: "showedOff" },
        then: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              when: "resolution",
              filter: { type: "rune", controller: "friendly", exhausted: true },
              count: { upTo: 2 },
              bind: "runes",
            },
            { kind: "ready", target: { bound: "runes" } },
          ],
        },
      },
    ],
  },
};
