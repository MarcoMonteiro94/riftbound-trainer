import type { CardScript } from "../schema";

/** "When you play me, play a 3 :rb_might: Mech unit token here." */
export const INDUSTRIOUS_MECHSMITH: CardScript = {
  name: "Industrious Mechsmith",
  abilities: [
    {
      id: "onPlayPlayMech",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "playToken", token: "Mech", count: 1, location: "here" },
    },
  ],
};
