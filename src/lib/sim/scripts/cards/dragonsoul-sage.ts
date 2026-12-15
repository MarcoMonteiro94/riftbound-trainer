import type { CardScript } from "../schema";

/** "[Reaction][>] [E]: [Add] [1]." */
export const DRAGONSOUL_SAGE: CardScript = {
  name: "Dragonsoul Sage",
  abilities: [
    {
      id: "addEnergy",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      cost: { exhaustSelf: true },
      effect: { kind: "add", energy: 1 },
    },
  ],
};
