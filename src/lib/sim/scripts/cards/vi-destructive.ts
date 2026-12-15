import type { CardScript } from "../schema";

/**
 * "[Ganking]. Recycle 1 from your trash: Give me +1 :rb_might: this turn."
 */
export const VI_DESTRUCTIVE: CardScript = {
  name: "Vi - Destructive",
  abilities: [
    {
      id: "recycleForMight",
      kind: "activated",
      cost: { recycleFromTrash: { count: 1 } },
      effect: { kind: "giveMight", target: "self", amount: 1, duration: "thisTurn" },
    },
  ],
  keywords: [{ id: "ganking" }],
};
