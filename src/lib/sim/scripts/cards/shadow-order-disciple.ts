import type { CardScript } from "../schema";

/** "When I move, you may [Burn 1] to give me +1 Might this turn." */
export const SHADOW_ORDER_DISCIPLE: CardScript = {
  name: "Shadow Order Disciple",
  abilities: [
    {
      id: "onMoveMayBurnPump",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "may", step: { kind: "burn", amount: 1 } },
          {
            kind: "ifYouDid",
            then: { kind: "giveMight", target: "self", amount: 1, duration: "thisTurn" },
          },
        ],
      },
    },
  ],
};
