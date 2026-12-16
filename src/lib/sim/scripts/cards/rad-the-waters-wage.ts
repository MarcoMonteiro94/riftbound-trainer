import type { CardScript } from "../schema";

/**
 * "[Hidden]. Play a Gold gear token exhausted. If it's your turn and you
 * played this from face down, play three ready Gold gear tokens instead."
 */
export const THE_WATERS_WAGE: CardScript = {
  name: "The Waters' Wage",
  abilities: [],
  keywords: [{ id: "hidden" }],
  effect: {
    kind: "if",
    condition: {
      kind: "all",
      conditions: [
        { kind: "turn", whose: "yours" },
        { kind: "playOrigin", origin: "facedown" },
      ],
    },
    then: { kind: "playToken", token: "Gold", count: 3, location: "base", exhausted: false },
    else: { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
  },
};
