import type { CardScript } from "../schema";

/** "When you hide a card here, play a Gold gear token exhausted." */
export const BANDLE_SCOUTS_ACADEMY: CardScript = {
  name: "Bandle Scouts' Academy",
  abilities: [
    {
      id: "onHidePlayGold",
      kind: "triggered",
      trigger: { event: "cardHidden", player: "you", here: true },
      effect: { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
    },
  ],
};
