import type { CardScript } from "../schema";

/**
 * "When you hide a card, ready me. / When you play a card from face down,
 * deal 2 to an enemy unit."
 */
export const KATARINA_RECKLESS: CardScript = {
  name: "Katarina - Reckless",
  abilities: [
    {
      id: "onHideReady",
      kind: "triggered",
      printedLine: 0,
      trigger: { event: "cardHidden", player: "you" },
      effect: { kind: "ready", target: "self" },
    },
    {
      id: "onPlayFromFacedownDeal",
      kind: "triggered",
      printedLine: 1,
      trigger: {
        event: "cardPlayed",
        player: "you",
        condition: { kind: "playOrigin", origin: "facedown" },
      },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "deal", target: { bound: "unit" }, amount: 2 },
        ],
      },
    },
  ],
};
