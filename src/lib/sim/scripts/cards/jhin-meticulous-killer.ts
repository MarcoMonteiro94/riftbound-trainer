import type { CardScript } from "../schema";

/**
 * "[Vision] (When you play me, look at the top card of your Main Deck. You may
 * recycle it.) If you've spent :rb_energy_4: or more to play a spell this
 * turn, you may play me for :rb_rune_mind:."
 */
export const JHIN_METICULOUS_KILLER: CardScript = {
  name: "Jhin - Meticulous Killer",
  abilities: [
    {
      id: "costMindAfterSpell",
      kind: "passive",
      condition: {
        kind: "spentAtLeast",
        whose: "you",
        resource: "energy",
        on: "spell",
        compare: { op: "gte", value: 4 },
      },
      effects: [
        {
          affects: "self",
          op: { kind: "modifyCost", replaceBase: { power: ["mind"] } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "vision" }],
};
