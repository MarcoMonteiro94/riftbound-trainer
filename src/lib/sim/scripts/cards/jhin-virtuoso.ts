import type { CardScript } from "../schema";

/**
 * "When you play a spell, if you spent [4] or more, you may banish it. Then,
 * if there are four spells banished with me, put each in its trash, channel 4
 * runes, and draw 1." The banished spells are Linked to Jhin (`linkObjects`);
 * once four are Linked, they all go to their owners' Trash.
 */
export const JHIN_VIRTUOSO: CardScript = {
  name: "Jhin - Virtuoso",
  abilities: [
    {
      id: "banishExpensiveSpells",
      kind: "triggered",
      optional: true,
      trigger: {
        event: "cardPlayed",
        player: "you",
        filter: { type: "spell", paidCost: { op: "gte", value: 4 } },
      },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "banish", target: { bound: "it" }, bind: "removed" },
          { kind: "linkObjects", linkId: "spells", target: { bound: "removed" } },
          { kind: "readLinked", linkId: "spells", bind: "linked" },
          {
            kind: "if",
            condition: {
              kind: "count",
              filter: { type: "spell", zone: "banishment", in: { bound: "linked" } },
              compare: { op: "eq", value: 4 },
            },
            then: {
              kind: "sequence",
              steps: [
                { kind: "putInTrash", target: { bound: "linked" } },
                { kind: "channel", amount: 4 },
                { kind: "draw", amount: 1 },
              ],
            },
          },
        ],
      },
    },
  ],
};
