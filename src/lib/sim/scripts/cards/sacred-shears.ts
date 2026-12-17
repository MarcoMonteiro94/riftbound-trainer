import type { CardScript } from "../schema";

/** "[Equip] [order]." */
// Effect Text (136) da unidade equipada: [Deathknell] — Draw 1.
export const SACRED_SHEARS: CardScript = {
  name: "Sacred Shears",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["order"] } }],
  effectText: [
    {
      id: "attachedDeathknell",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "grantKeyword",
            keyword: {
              id: "deathknell",
              ability: {
                id: "deathknellDraw",
                kind: "triggered",
                trigger: { event: "unitKilled", filter: { self: true } },
                effect: { kind: "draw", amount: 1 },
              },
            },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
