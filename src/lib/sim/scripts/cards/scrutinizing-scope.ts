import type { CardScript } from "../schema";

const topMatches = (guess: string, type: "unit" | "gear" | "spell") => ({
  kind: "all" as const,
  conditions: [
    { kind: "boundIs" as const, bound: "guess", value: guess },
    {
      kind: "count" as const,
      filter: { type, zone: "mainDeck" as const, in: { bound: "revealed" } },
      compare: { op: "gte" as const, value: 1 },
    },
  ],
});

/**
 * "[1], [Exhaust]: Choose an opponent. They guess a card type. Reveal the top
 * card of your Main Deck. If it has that type, recycle it. Otherwise, draw it."
 */
export const SCRUTINIZING_SCOPE: CardScript = {
  name: "Scrutinizing Scope",
  abilities: [
    {
      id: "guessTopCard",
      kind: "activated",
      cost: { energy: 1, exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choosePlayer", among: "opponent", bind: "opp" },
          {
            kind: "chooseOption",
            options: ["Unit", "Gear", "Spell"],
            chooser: { boundPlayer: { bound: "opp" } },
            bind: "guess",
          },
          { kind: "reveal", amount: 1, bind: "revealed" },
          {
            kind: "if",
            condition: topMatches("Unit", "unit"),
            then: { kind: "recycle", target: { bound: "revealed" } },
            else: {
              kind: "if",
              condition: topMatches("Gear", "gear"),
              then: { kind: "recycle", target: { bound: "revealed" } },
              else: {
                kind: "if",
                condition: topMatches("Spell", "spell"),
                then: { kind: "recycle", target: { bound: "revealed" } },
                else: { kind: "draw", amount: 1 },
              },
            },
          },
        ],
      },
    },
  ],
};
