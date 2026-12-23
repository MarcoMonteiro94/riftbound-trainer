import type { CardScript } from "../schema";

/**
 * "When you conquer, you may exhaust me to reveal the top 2 cards of your Main
 * Deck. You may banish one, then play it. Recycle the rest." (errata, #1405)
 */
export const REKSAI_VOID_BURROWER: CardScript = {
  name: "Rek'sai - Void Burrower",
  abilities: [
    {
      id: "onConquerExhaustRevealPlay",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you" },
      optional: true,
      cost: { exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "reveal", amount: 2, bind: "revealed" },
          {
            kind: "chooseFromLooked",
            from: { bound: "revealed" },
            count: { upTo: 1 },
            bind: "chosen",
            action: "play",
          },
          { kind: "banish", target: { bound: "chosen" }, bind: "banished" },
          {
            kind: "playCardFrom",
            from: "banishment",
            filter: { in: { bound: "banished" } },
            location: "chosen",
          },
          { kind: "recycle", target: { bound: "revealed" } },
        ],
      },
    },
  ],
};
