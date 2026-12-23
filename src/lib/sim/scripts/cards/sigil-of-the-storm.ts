import type { CardScript } from "../schema";

/** "When you conquer here, you must recycle one of your runes." */
export const SIGIL_OF_THE_STORM: CardScript = {
  name: "Sigil of the Storm",
  abilities: [
    {
      id: "onConquerRecycleRune",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you", here: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "rune", controller: "friendly" },
            count: { exact: 1 },
            // "This doesn't choose anything" (errata): picked on resolution.
            when: "resolution",
            bind: "rune",
          },
          { kind: "recycle", target: { bound: "rune" } },
        ],
      },
    },
  ],
};
