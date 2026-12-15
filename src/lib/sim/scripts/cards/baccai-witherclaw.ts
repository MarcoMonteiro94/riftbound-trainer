import type { CardScript } from "../schema";

/**
 * "[Empower] [1][R][R]. [Empowered][>] I have +2 Might.
 * [Empowered][>][>>][Deathknell][>] Channel 2 runes exhausted."
 */
export const BACCAI_WITHERCLAW: CardScript = {
  name: "Baccai Witherclaw",
  abilities: [],
  keywords: [
    { id: "empower", value: { energy: 1, power: ["A", "A"] } },
    {
      id: "empowered",
      ability: {
        id: "empoweredText",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "modifyMight", amount: 2 },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
    {
      id: "deathknell",
      ability: {
        id: "deathknellChannel",
        kind: "triggered",
        trigger: {
          event: "unitKilled",
          filter: { self: true },
          condition: { kind: "sourceEmpowered" },
        },
        effect: { kind: "channel", amount: 2, exhausted: true },
      },
    },
  ],
};
