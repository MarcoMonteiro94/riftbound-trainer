import type { CardScript } from "../schema";

/**
 * "[Hidden]. [Temporary]. When you play me, play two Reflection unit tokens
 * here. Then do this: They become copies of me." (errata, #1405). The copies
 * are a Reflexive Trigger (388), once the tokens are on the board.
 */
export const KEEPER_OF_MASKS: CardScript = {
  name: "Keeper of Masks",
  abilities: [
    {
      id: "onPlayTwoReflections",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "playToken", token: "Reflection", count: 2, location: "here", bind: "tokens" },
          {
            kind: "doThis",
            step: { kind: "copyTraits", target: { bound: "tokens" }, from: "self" },
          },
        ],
      },
    },
  ],
  keywords: [{ id: "hidden" }, { id: "temporary" }],
};
