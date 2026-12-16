import type { CardScript } from "../schema";

/**
 * "[1], [E]: Give a friendly unit \"I have [Assault] equal to my [Shield]\" this turn."
 */
export const KSANTE_PRIDE_OF_NAZUMAH: CardScript = {
  name: "K'Sante - Pride of Nazumah",
  abilities: [
    {
      id: "giveAssaultEqualToShield",
      kind: "activated",
      cost: { energy: 1, exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "unit",
          },
          {
            kind: "grantKeyword",
            target: { bound: "unit" },
            keyword: "assault",
            value: { shieldOf: { bound: "unit" } },
            duration: "thisTurn",
          },
        ],
      },
    },
  ],
};
