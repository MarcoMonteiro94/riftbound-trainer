import type { CardScript } from "../schema";

/**
 * "[Action]. Kill any number of friendly Bomb tokens. At end of turn, play
 * that many Bomb tokens to a single battlefield."
 */
export const HEXPLOSIVE_MINFIELD: CardScript = {
  name: "Hexplosive Minefield",
  abilities: [],
  keywords: [{ id: "action" }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "gear", tags: ["Bomb"], controller: "friendly", token: true },
        count: "anyNumber",
        bind: "bombs",
      },
      { kind: "kill", target: { bound: "bombs" } },
      {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn" },
          ability: {
            id: "endPlayBombs",
            kind: "triggered",
            trigger: { event: "stepStarted", step: "ending" },
            effect: {
              kind: "playToken",
              token: "Bomb",
              count: { bound: "bombs" },
              location: "chosenBattlefield",
            },
          },
        },
      },
    ],
  },
};
