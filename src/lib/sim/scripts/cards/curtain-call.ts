import type { CardScript } from "../schema";

/**
 * "[Repeat] — [1] / [C] / [1][C] (You may pay each additional cost to repeat
 * this spell's effect.) Choose one you haven't already chosen — • Draw 1. •
 * Deal 2 to a unit at a battlefield. • Deal 3 to a unit at a base. • Give a
 * unit at a battlefield -4 Might this turn."
 */
export const CURTAIN_CALL: CardScript = {
  name: "Curtain Call",
  abilities: [],
  keywords: [
    { id: "repeat", value: { energy: 1 } },
    { id: "repeat", value: { power: ["A"] } },
    { id: "repeat", value: { energy: 1, power: ["A"] } },
  ],
  effect: {
    kind: "chooseMode",
    count: 1,
    excludeChosenThisTurn: true,
    modes: [
      { kind: "draw", amount: 1 },
      {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", location: "battlefield" },
            count: { exact: 1 },
            bind: "battlefieldUnit",
          },
          { kind: "deal", target: { bound: "battlefieldUnit" }, amount: 2 },
        ],
      },
      {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", location: "base" },
            count: { exact: 1 },
            bind: "baseUnit",
          },
          { kind: "deal", target: { bound: "baseUnit" }, amount: 3 },
        ],
      },
      {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", location: "battlefield" },
            count: { exact: 1 },
            bind: "weakened",
          },
          {
            kind: "giveMight",
            target: { bound: "weakened" },
            amount: -4,
            duration: "thisTurn",
          },
        ],
      },
    ],
  },
};
