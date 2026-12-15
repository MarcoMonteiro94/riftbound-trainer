import type { CardScript } from "../schema";

/**
 * "When I become ready, choose one to give me this turn —
 * • [Assault 2] • [Deflect 2] • [Ganking]"
 */
export const JAYCE_HAMMER_IN_HAND: CardScript = {
  name: "Jayce - Hammer in Hand",
  abilities: [
    {
      id: "onReadyChooseKeyword",
      kind: "triggered",
      trigger: { event: "readied", filter: { self: true } },
      effect: {
        kind: "chooseMode",
        count: 1,
        modes: [
          {
            kind: "grantKeyword",
            target: "self",
            keyword: "assault",
            value: 2,
            duration: "thisTurn",
          },
          {
            kind: "grantKeyword",
            target: "self",
            keyword: "deflect",
            value: 2,
            duration: "thisTurn",
          },
          {
            kind: "grantKeyword",
            target: "self",
            keyword: "ganking",
            duration: "thisTurn",
          },
        ],
      },
    },
  ],
};
