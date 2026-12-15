import type { CardScript } from "../schema";

/** "When a unit moves from here, give it +1 :rb_might: this turn." */
export const BACK_ALLEY_BAR: CardScript = {
  name: "Back-Alley Bar",
  abilities: [
    {
      id: "onMoveFromHere",
      kind: "triggered",
      trigger: { event: "unitMoved", fromHere: true },
      effect: { kind: "giveMight", target: { bound: "it" }, amount: 1, duration: "thisTurn" },
    },
  ],
};
