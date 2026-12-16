import type { CardScript } from "../schema";

/**
 * "If Neeko is in your deck, choose up to 3 different legends in addition to
 * your starting legend. When you play me, choose one of those Legends and add
 * it to your Legend Zone while I'm on the board."
 *
 * The deck-building choice is the deck's `sideLegends` (public); the Play
 * Effect borrows one of them into the Legend Zone until Neeko leaves the board.
 */
export const NEEKO_BLENDING_IN: CardScript = {
  name: "Neeko - Blending In",
  abilities: [
    {
      id: "onPlayBorrowSideLegend",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "legend", zone: "sideLegends", owner: "friendly" },
            count: { exact: 1 },
            bind: "legend",
          },
          { kind: "borrowLegend", target: { bound: "legend" } },
        ],
      },
    },
  ],
};
