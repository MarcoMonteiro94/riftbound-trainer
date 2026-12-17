import type { CardScript } from "../schema";

/** "[Equip] [order]." */
// Effect Text (136) da unidade equipada: When I move, play a 1 Might Recruit unit token here.
export const EYE_OF_THE_HERALD: CardScript = {
  name: "Eye of the Herald",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["order"] } }],
  effectText: [
    {
      id: "attachedMoveRecruit",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true, location: "battlefield" } },
      effect: { kind: "playToken", token: "Recruit", count: 1, location: "here" },
    },
  ],
};
