import type { CardScript } from "../schema";

/**
 * "Each other player chooses Cards or Runes. For each player that chooses
 * Cards, you and that player each draw 1. For each player that chooses Runes,
 * you and that player each channel 1 rune exhausted."
 */
export const PARTY_FAVORS: CardScript = {
  name: "Party Favors",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choosePlayer", among: "opponent", bind: "other" },
      {
        kind: "chooseOption",
        options: ["Cards", "Runes"],
        chooser: { boundPlayer: { bound: "other" } },
        bind: "pick",
      },
      {
        kind: "if",
        condition: { kind: "boundIs", bound: "pick", value: "Cards" },
        then: {
          kind: "sequence",
          steps: [
            { kind: "draw", who: "you", amount: 1 },
            { kind: "draw", who: { boundPlayer: { bound: "other" } }, amount: 1 },
          ],
        },
        else: {
          kind: "sequence",
          steps: [
            { kind: "channel", amount: 1, exhausted: true, player: "you" },
            {
              kind: "channel",
              amount: 1,
              exhausted: true,
              player: { boundPlayer: { bound: "other" } },
            },
          ],
        },
      },
    ],
  },
};
