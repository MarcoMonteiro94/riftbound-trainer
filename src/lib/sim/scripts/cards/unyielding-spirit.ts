import type { CardScript } from "../schema";

/** "[Reaction]. Prevent all spell and ability damage this turn." */
export const UNYIELDING_SPIRIT: CardScript = {
  name: "Unyielding Spirit",
  keywords: [{ id: "reaction" }],
  abilities: [],
  effect: {
    kind: "prevent",
    all: true,
    amount: "all",
    sourceType: "spellOrAbility",
    excludeCombat: true,
    duration: "thisTurn",
  },
};
