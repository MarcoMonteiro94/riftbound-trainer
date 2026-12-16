import type { CardScript } from "../schema";

/** "When I become exhausted, [Predict]." */
export const STRIGIAN_ORACLE: CardScript = {
  name: "Strigian Oracle",
  abilities: [
    {
      id: "onExhaustPredict",
      kind: "triggered",
      trigger: { event: "exhausted", filter: { self: true } },
      effect: { kind: "predict", amount: 1 },
    },
  ],
};
