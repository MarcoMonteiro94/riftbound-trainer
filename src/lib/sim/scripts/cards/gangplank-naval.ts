import type { CardScript } from "../schema";

const spellOrAbility = {
  kind: "any" as const,
  conditions: [
    { kind: "eventSourceType" as const, sourceType: "spell" as const },
    { kind: "eventSourceType" as const, sourceType: "ability" as const },
  ],
};

const chosenBySpellOrAbility = {
  kind: "all" as const,
  conditions: [spellOrAbility, { kind: "eventChooses" as const, value: true }],
};

const insteadPlusThreeThisTurn = [
  {
    kind: "giveMight" as const,
    target: { bound: "event" },
    amount: 3,
    duration: "thisTurn" as const,
  },
];

/**
 * "[Empower] [body][body]. [Empowered][>] If a spell or ability that chooses
 * me would stun me, give me -Might, or return me to hand, give me +3 Might
 * this turn instead."
 */
export const GANGPLANK_NAVAL: CardScript = {
  name: "Gangplank - Naval",
  abilities: [],
  keywords: [
    { id: "empower", value: { power: ["body", "body"] } },
    {
      id: "empowered",
      ability: {
        id: "empoweredStunReplacement",
        kind: "replacement",
        event: "wouldStun",
        filter: { self: true },
        condition: chosenBySpellOrAbility,
        mode: "instead",
        replaceWith: insteadPlusThreeThisTurn,
      },
    },
    {
      id: "empowered",
      ability: {
        id: "empoweredNegativeMightReplacement",
        kind: "replacement",
        event: "wouldGiveMight",
        filter: { self: true },
        condition: {
          kind: "all",
          conditions: [
            ...chosenBySpellOrAbility.conditions,
            { kind: "eventAmount", compare: { op: "lt", value: 0 } },
          ],
        },
        mode: "instead",
        replaceWith: insteadPlusThreeThisTurn,
      },
    },
    {
      id: "empowered",
      ability: {
        id: "empoweredReturnReplacement",
        kind: "replacement",
        event: "wouldReturnToHand",
        filter: { self: true },
        condition: chosenBySpellOrAbility,
        mode: "instead",
        replaceWith: insteadPlusThreeThisTurn,
      },
    },
  ],
};
