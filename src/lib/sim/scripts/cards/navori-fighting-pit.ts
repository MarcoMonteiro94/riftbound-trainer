import type { CardScript } from "../schema";

/**
 * "When you hold here, buff a unit here." Any unit at this battlefield, theirs or yours; a unit
 * that already has a Buff gets no other (427.1.b.1), so the choice can be wasted by design.
 */
export const NAVORI_FIGHTING_PIT: CardScript = {
  name: "Navori Fighting Pit",
  abilities: [
    {
      id: "onHoldBuff",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", player: "you", here: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", location: "here" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "buff", target: { bound: "unit" } },
        ],
      },
    },
  ],
};
