import type { CardScript } from "../schema";

/**
 * "[Accelerate]. Other buffed friendly units at my battlefield have +2 Might."
 */
export const LEE_SIN_CENTERED: CardScript = {
  name: "Lee Sin - Centered",
  abilities: [
    {
      id: "otherBuffedHereMight",
      kind: "passive",
      effects: [
        {
          affects: {
            type: "unit",
            controller: "friendly",
            buffed: true,
            location: "hereBattlefield",
            self: false,
          },
          op: { kind: "modifyMight", amount: 2 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "accelerate" }],
};
