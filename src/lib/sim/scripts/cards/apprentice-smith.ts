import type { CardScript } from "../schema";

/**
 * "When I move, reveal the top card of your Main Deck. If it's a gear, draw it.
 * Otherwise, recycle it."
 */
export const APPRENTICE_SMITH: CardScript = {
  name: "Apprentice Smith",
  abilities: [
    {
      id: "onMoveRevealGear",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "reveal", amount: 1, bind: "revealed" },
          {
            kind: "chooseFromLooked",
            from: { bound: "revealed" },
            filter: { type: "gear" },
            count: { exact: 1 },
            bind: "chosen",
          },
          { kind: "moveLooked", target: { bound: "chosen" }, to: "hand" },
          { kind: "recycle", target: { bound: "revealed" } },
        ],
      },
    },
  ],
};
