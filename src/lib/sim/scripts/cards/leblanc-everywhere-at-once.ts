import type { CardScript } from "../schema";

/**
 * "[Backline]. Your [Temporary] effects at my battlefield don't trigger."
 */
export const LEBLANC_EVERYWHERE_AT_ONCE: CardScript = {
  name: "LeBlanc - Everywhere At Once",
  abilities: [
    {
      id: "suppressTemporaryHere",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: { kind: "suppressTrigger", keyword: "temporary", at: "here" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "backline" }],
};
