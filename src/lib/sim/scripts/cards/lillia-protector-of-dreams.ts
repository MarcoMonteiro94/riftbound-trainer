import type { CardScript } from "../schema";

/**
 * "When you play a token unit, give me +1 Might this turn. / Your token units
 * have [Tank]."
 */
export const LILLIA_PROTECTOR_OF_DREAMS: CardScript = {
  name: "Lillia - Protector of Dreams",
  abilities: [
    {
      id: "onPlayTokenUnitGrow",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        player: "you",
        filter: { type: "unit", token: true },
      },
      effect: { kind: "giveMight", target: "self", amount: 1, duration: "thisTurn" },
    },
    {
      id: "tokenUnitsTank",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly", token: true },
          op: { kind: "grantKeyword", keyword: { id: "tank" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
