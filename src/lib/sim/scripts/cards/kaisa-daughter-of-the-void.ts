import type { CardScript } from "../schema";

/**
 * ":rb_exhaust:: [Reaction] — [Add] :rb_rune_rainbow:. Use only to play
 * spells."
 */
export const KAISA_DAUGHTER_OF_THE_VOID: CardScript = {
  name: "Kai'Sa - Daughter of the Void",
  abilities: [
    {
      id: "addRainbowForSpells",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      cost: { exhaustSelf: true },
      effect: { kind: "add", universal: 1, spendOnly: "spells" },
    },
  ],
};
