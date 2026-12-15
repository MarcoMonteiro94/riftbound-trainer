import type { CardScript } from "../schema";

/** "[Deflect]. When I conquer, draw 1 or channel 1 rune exhausted." */
export const QIYANA_VICTORIOUS: CardScript = {
  name: "Qiyana - Victorious",
  abilities: [
    {
      id: "onConquerChoose",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", filter: { self: true } },
      effect: {
        kind: "chooseMode",
        count: 1,
        modes: [
          { kind: "draw", amount: 1 },
          { kind: "channel", amount: 1, exhausted: true },
        ],
      },
    },
  ],
  keywords: [{ id: "deflect" }],
};
