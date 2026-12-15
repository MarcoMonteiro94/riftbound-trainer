import type { CardScript } from "../schema";

/**
 * "When you play this, banish your hand and trash, then [Burn 7]. Skip your
 * Draw Phase. You may play cards from your trash. If a card would go to your
 * trash from anywhere other than your Main Deck, banish it instead."
 */
export const ENDLESS_RICHES: CardScript = {
  name: "Endless Riches",
  abilities: [
    {
      id: "onPlayBanishHandTrashBurn",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "banish", target: { zone: "hand", owner: "friendly" } },
          { kind: "banish", target: { zone: "trash", owner: "friendly" } },
          { kind: "burn", amount: 7 },
        ],
      },
    },
    {
      id: "skipDrawPhase",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: { kind: "skipPhase", phase: "draw" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "playFromTrash",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: { kind: "permission", fromZone: "trash" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "banishInsteadOfTrash",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: { kind: "replaceTrash" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
