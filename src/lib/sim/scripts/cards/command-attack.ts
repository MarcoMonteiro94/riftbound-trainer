import type { CardScript } from "../schema";

/**
 * "Choose one — • Move a friendly gear with [Deploy] to a battlefield. • Look
 * at the top 5 cards of your Main Deck. You may reveal a gear from among them
 * and draw it. Recycle the rest."
 */
export const COMMAND_ATTACK: CardScript = {
  name: "Command: Attack",
  abilities: [],
  effect: {
    kind: "chooseMode",
    count: 1,
    modes: [
      {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "gear", controller: "friendly", keyword: "deploy" },
            count: { exact: 1 },
            bind: "gear",
          },
          {
            kind: "move",
            units: { bound: "gear" },
            to: "chosen",
            filter: { type: "battlefield" },
          },
        ],
      },
      {
        kind: "sequence",
        steps: [
          { kind: "look", amount: 5, bind: "looked" },
          {
            kind: "chooseFromLooked",
            from: { bound: "looked" },
            filter: { type: "gear" },
            count: { upTo: 1 },
            bind: "chosen",
          },
          { kind: "moveLooked", target: { bound: "chosen" }, to: "hand", reveal: true },
          { kind: "recycle", target: { bound: "looked" } },
        ],
      },
    ],
  },
};
