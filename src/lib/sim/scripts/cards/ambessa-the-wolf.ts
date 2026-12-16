import type { CardScript } from "../schema";

/**
 * "[Empower] [3][body]. [Empowered][>] I have +3 Might and can't be dealt
 * damage unless I'm in combat."
 */
export const AMBESSA_THE_WOLF: CardScript = {
  name: "Ambessa - The Wolf",
  abilities: [],
  keywords: [
    { id: "empower", value: { energy: 3, power: ["body"] } },
    {
      id: "empowered",
      ability: {
        id: "empoweredMight",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "modifyMight", amount: 3 },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
    {
      id: "empowered",
      ability: {
        id: "empoweredDamageShield",
        kind: "passive",
        condition: {
          kind: "not",
          condition: { kind: "source", filter: { inCombat: true } },
        },
        effects: [
          {
            affects: "self",
            op: { kind: "restriction", action: "dealDamage" },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
};
