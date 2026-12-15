import type { CardScript } from "../schema";

/**
 * "At the start of your Beginning Phase, you may kill a unit you control here
 * to draw 1. (This happens before scoring.)"
 */
export const DUSK_ROSE_LAB: CardScript = {
  name: "Dusk Rose Lab",
  abilities: [
    {
      id: "onBeginningMayKillDraw",
      kind: "triggered",
      trigger: { event: "phaseStarted", phase: "beginning", player: "you" },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "may",
            step: {
              kind: "sequence",
              steps: [
                {
                  kind: "choose",
                  filter: { type: "unit", controller: "friendly", location: "here" },
                  count: { exact: 1 },
                  bind: "unit",
                },
                { kind: "kill", target: { bound: "unit" } },
              ],
            },
          },
          { kind: "ifYouDid", then: { kind: "draw", amount: 1 } },
        ],
      },
    },
  ],
};
