import type { CardScript } from "../schema";

/** "[Empower] [3]. [Empowered][>] When I move, draw 1." */
export const COVERT_INFORMANT: CardScript = {
  name: "Covert Informant",
  abilities: [],
  keywords: [
    { id: "empower", value: { energy: 3 } },
    {
      id: "empowered",
      ability: {
        id: "empoweredMoveDraw",
        kind: "triggered",
        trigger: { event: "unitMoved", filter: { self: true } },
        effect: { kind: "draw", amount: 1 },
      },
    },
  ],
};
