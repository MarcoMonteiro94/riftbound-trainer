import type { CardScript } from "../schema";

/**
 * "[Empower] – [1], [E]. Disempower me, [E]: Reduce the cost of the next unit
 * you play this turn by [2][A] and give it \"Kill me at end of turn.\""
 */
export const EKKO_BOY_WHO_SHATTERED_TIME: CardScript = {
  name: "Ekko - Boy Who Shattered Time",
  abilities: [
    {
      id: "disempowerNextUnit",
      kind: "activated",
      cost: { disempowerSelf: true, exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "createDelayed",
            delayed: {
              window: { duration: "thisTurn", once: true, filter: { type: "unit" } },
              ability: {
                id: "nextUnitDiscount",
                kind: "passive",
                effects: [
                  {
                    affects: { player: "you" },
                    op: { kind: "modifyCost", discount: { component: "energy", amount: 2 } },
                    duration: "thisTurn",
                  },
                  {
                    affects: { player: "you" },
                    op: { kind: "modifyCost", discount: { component: "power", amount: 1 } },
                    duration: "thisTurn",
                  },
                ],
              },
            },
          },
          {
            kind: "createDelayed",
            delayed: {
              window: { duration: "thisTurn", once: true },
              ability: {
                id: "nextUnitKillAtEnd",
                kind: "triggered",
                trigger: { event: "cardPlayed", filter: { type: "unit", controller: "friendly" } },
                effect: {
                  kind: "createDelayed",
                  delayed: {
                    window: { duration: "thisTurn" },
                    ability: {
                      id: "killNextUnitAtEnd",
                      kind: "triggered",
                      trigger: { event: "stepStarted", step: "ending" },
                      effect: { kind: "kill", target: { bound: "it" } },
                    },
                  },
                },
              },
            },
          },
        ],
      },
    },
  ],
  keywords: [{ id: "empower", value: { energy: 1, exhaustSelf: true } }],
};
