import type { CardScript } from "../schema";

/**
 * "You may spend 3 XP as an additional cost to play me. When you play me, each
 * player must kill one of their units. If you paid my additional cost, you
 * don't kill a unit this way."
 */
export const SAFETY_INSPECTOR: CardScript = {
  name: "Safety Inspector",
  abilities: [
    {
      id: "onPlayKillUnits",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "ifYouDid",
        additional: "xp",
        then: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              when: "resolution",
              chooser: "opponent",
              filter: { type: "unit", controller: "friendly" },
              count: { exact: 1 },
              bind: "unit",
            },
            { kind: "kill", target: { bound: "unit" } },
          ],
        },
        else: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              when: "resolution",
              chooser: "each",
              filter: { type: "unit", controller: "friendly" },
              count: { exact: 1 },
              bind: "unit",
            },
            { kind: "kill", target: { bound: "unit" } },
          ],
        },
      },
    },
  ],
  additionalCosts: [{ id: "xp", optional: true, cost: { spendXp: 3 } }],
};
