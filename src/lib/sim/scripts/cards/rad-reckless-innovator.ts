import type { CardScript } from "../schema";

/**
 * "[Accelerate]. When I become exhausted choose one — Play a Gold gear token
 * exhausted. / Pay [chaos] to draw 1."
 */
export const RECKLESS_INNOVATOR: CardScript = {
  name: "Reckless Innovator",
  abilities: [
    {
      id: "onExhaustedChoose",
      kind: "triggered",
      trigger: { event: "exhausted", filter: { self: true } },
      effect: {
        kind: "chooseMode",
        count: 1,
        modes: [
          { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
          {
            kind: "payToDo",
            cost: { power: ["chaos"] },
            step: { kind: "draw", amount: 1 },
          },
        ],
      },
    },
  ],
  keywords: [{ id: "accelerate" }],
};
