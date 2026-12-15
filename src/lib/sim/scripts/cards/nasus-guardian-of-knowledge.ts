import type { CardScript } from "../schema";

/** "Once each turn, when an enemy unit here dies, channel 1 rune exhausted." */
export const NASUS_GUARDIAN_OF_KNOWLEDGE: CardScript = {
  name: "Nasus - Guardian of Knowledge",
  abilities: [
    {
      id: "onEnemyUnitDiedHereChannel",
      kind: "triggered",
      limit: { per: "turn", times: 1 },
      trigger: {
        event: "unitKilled",
        filter: { type: "unit", controller: "enemy", location: "here" },
      },
      effect: { kind: "channel", amount: 1, exhausted: true },
    },
  ],
};
