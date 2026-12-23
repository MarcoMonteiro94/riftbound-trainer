import type { CardScript } from "../schema";

/**
 * "[1], [E]: Play a Bomb gear token to a battlefield.
 * When I defend, you may kill a friendly gear to give me +2 Might this turn."
 */
export const ZIGGS_EXPLOSIVE: CardScript = {
  name: "Ziggs - Explosive",
  abilities: [
    {
      id: "exhaustPlayBomb",
      kind: "activated",
      cost: { energy: 1, exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            when: "resolution",
            filter: { type: "battlefield" },
            count: { exact: 1 },
            bind: "field",
          },
          { kind: "playToken", token: "Bomb", count: 1, location: { bound: "field" } },
        ],
      },
    },
    {
      id: "onDefendKillGearMight",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "defender", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            when: "resolution",
            filter: { type: "gear", controller: "friendly" },
            count: { upTo: 1 },
            bind: "gear",
          },
          {
            kind: "if",
            condition: { kind: "bound", bound: "gear" },
            then: {
              kind: "sequence",
              steps: [
                { kind: "kill", target: { bound: "gear" } },
                {
                  kind: "ifYouDid",
                  then: { kind: "giveMight", target: "self", amount: 2, duration: "thisTurn" },
                },
              ],
            },
          },
        ],
      },
    },
  ],
};
