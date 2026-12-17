import type { CardScript } from "../schema";

/** "[Equip] [calm]." */
// Effect Text (136) da unidade equipada: [Tank]
export const DORANS_SHIELD: CardScript = {
  name: "Doran's Shield",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["calm"] } }],
  effectText: [
    {
      id: "attachedTank",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "grantKeyword", keyword: { id: "tank" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
