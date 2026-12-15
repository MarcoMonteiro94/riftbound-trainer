import type { CardScript } from "../schema";

/** "When I move from a battlefield, give me +2 :rb_might: this turn." */
export const HARPOON_SQUAD: CardScript = {
  name: "Harpoon Squad",
  abilities: [
    {
      id: "onMoveFromBattlefield",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true }, from: "battlefield" },
      effect: { kind: "giveMight", target: "self", amount: 2, duration: "thisTurn" },
    },
  ],
};
