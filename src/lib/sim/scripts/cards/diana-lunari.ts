import type { CardScript } from "../schema";

/**
 * "When a showdown begins here, you may pay :rb_energy_1:. If you do, [Predict],
 * then reveal the top card of your Main Deck. If it's a spell, draw it."
 */
export const DIANA_LUNARI: CardScript = {
  name: "Diana - Lunari",
  abilities: [
    {
      id: "onShowdownPayPredict",
      kind: "triggered",
      trigger: { event: "showdownStarted", here: true },
      optional: true,
      cost: { energy: 1 },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "predict", amount: 1 },
          { kind: "reveal", amount: 1, bind: "revealed" },
          {
            kind: "chooseFromLooked",
            from: { bound: "revealed" },
            filter: { type: "spell" },
            count: { exact: 1 },
            bind: "chosen",
          },
          { kind: "moveLooked", target: { bound: "chosen" }, to: "hand" },
        ],
      },
    },
  ],
};
