import type { CardScript } from "../schema";

/** "At the end of your turn, if I'm at a battlefield, ready up to 4 friendly runes." */
export const SONA_HARMONIOUS: CardScript = {
  name: "Sona - Harmonious",
  abilities: [
    {
      id: "endOfTurnReadyRunes",
      kind: "triggered",
      trigger: {
        event: "stepStarted",
        step: "ending",
        player: "you",
        condition: {
          kind: "source",
          filter: { type: "unit", location: "battlefield" },
        },
      },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "rune", controller: "friendly", exhausted: true },
            count: { upTo: 4 },
            bind: "runes",
          },
          { kind: "ready", target: { bound: "runes" } },
        ],
      },
    },
  ],
};
