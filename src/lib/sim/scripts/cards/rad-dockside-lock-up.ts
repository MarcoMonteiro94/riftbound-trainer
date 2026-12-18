import type { CardScript } from "../schema";

/**
 * "[Deploy]. When you play this, banish a unit here. When you hold here, kill
 * this to play the banished card, ignoring its cost. (Tokens aren't cards.)"
 */
export const DOCKSIDE_LOCK_UP: CardScript = {
  name: "Dockside Lock-Up",
  abilities: [
    {
      id: "onPlayBanishUnitHere",
      kind: "triggered",
      printedLine: 1,
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", location: "here" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "banish", target: { bound: "unit" }, bind: "banished" },
          { kind: "linkObjects", linkId: "banishedCard", target: { bound: "banished" } },
        ],
      },
    },
    {
      id: "onHoldKillPlayBanished",
      kind: "triggered",
      printedLine: 2,
      trigger: { event: "scored", method: "hold", player: "you", here: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "readLinked", linkId: "banishedCard", bind: "card" },
          {
            kind: "if",
            condition: { kind: "bound", bound: "card" },
            then: {
              kind: "sequence",
              steps: [
                { kind: "kill", target: "self" },
                {
                  kind: "playCardFrom",
                  from: "banishment",
                  filter: { in: { bound: "card" } },
                  cost: { ignore: { all: true } },
                },
              ],
            },
          },
        ],
      },
    },
  ],
  keywords: [{ id: "deploy" }],
};
