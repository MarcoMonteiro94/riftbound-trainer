import type { CardScript } from "../schema";

/** "For each player, the first time they play a unit or gear here each turn, they Predict." */
export const RAKELSTAKE: CardScript = {
  name: "Rakelstake",
  abilities: [
    {
      id: "firstPlayedHerePredict",
      kind: "triggered",
      limit: { per: "turn", times: 1, perPlayer: true },
      actor: "eventPlayer",
      trigger: { event: "cardPlayed", filter: { type: ["unit", "gear"] }, here: true },
      effect: { kind: "predict", amount: 1 },
    },
  ],
};
