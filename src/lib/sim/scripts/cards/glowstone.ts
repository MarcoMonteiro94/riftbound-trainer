import type { CardScript } from "../schema";

/**
 * "[Empower] [A][A]. Disempower this, [E]: Choose a player. They gain control
 * of this and recall it. At the end of your turn, kill this and deal 5 to all
 * units you control."
 */
export const GLOWSTONE: CardScript = {
  name: "Glowstone",
  abilities: [
    {
      id: "handOver",
      kind: "activated",
      cost: { disempowerSelf: true, exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choosePlayer", among: "any", bind: "chosen" },
          {
            kind: "gainControl",
            target: "self",
            player: { boundPlayer: { bound: "chosen" } },
          },
          { kind: "recall", target: "self" },
        ],
      },
    },
    {
      id: "endOfTurnKillAndDeal",
      kind: "triggered",
      trigger: { event: "stepStarted", step: "ending", player: "you" },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "kill", target: "self" },
          { kind: "deal", target: { type: "unit", controller: "friendly" }, amount: 5 },
        ],
      },
    },
  ],
  keywords: [{ id: "empower", value: { power: ["A", "A"] } }],
};
