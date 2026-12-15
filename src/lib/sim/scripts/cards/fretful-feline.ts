import type { CardScript } from "../schema";

/** "When I become ready, give me +2 Might this turn." */
export const FRETFUL_FELINE: CardScript = {
  name: "Fretful Feline",
  abilities: [
    {
      id: "onReadyGrow",
      kind: "triggered",
      trigger: { event: "readied", filter: { self: true } },
      effect: { kind: "giveMight", target: "self", amount: 2, duration: "thisTurn" },
    },
  ],
};
