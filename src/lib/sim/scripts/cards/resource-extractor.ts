import type { CardScript } from "../schema";

/**
 * "[Deploy]. At the end of your turn, if you control this battlefield, play a
 * Gold gear token exhausted."
 */
export const RESOURCE_EXTRACTOR: CardScript = {
  name: "Resource Extractor",
  abilities: [
    {
      id: "endOfTurnControlGold",
      kind: "triggered",
      trigger: {
        event: "stepStarted",
        step: "ending",
        player: "you",
        condition: { kind: "controlSourceBattlefield", whose: "you" },
      },
      effect: { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
    },
  ],
  keywords: [{ id: "deploy" }],
};
