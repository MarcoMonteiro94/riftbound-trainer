import type { CardScript } from "../schema";

/**
 * "[Deploy]. Opponents must pay [1][rainbow] to move one or more units to this
 * battlefield. [Deathknell] Draw 1."
 */
export const GRAVITY_FIELD: CardScript = {
  name: "Gravity Field",
  abilities: [
    {
      id: "opponentsPayToMoveHere",
      kind: "passive",
      effects: [
        {
          affects: { player: "opponent" },
          op: { kind: "standardMoveCost", flat: { energy: 1, power: ["A"] }, at: "here" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [
    { id: "deploy" },
    {
      id: "deathknell",
      ability: {
        id: "deathknellDraw",
        kind: "triggered",
        trigger: { event: "unitKilled", filter: { self: true } },
        effect: { kind: "draw", amount: 1 },
      },
    },
  ],
};
