import type { CardScript } from "../schema";

/**
 * "At the start of your Main Phase, you may pay [1] to choose a friendly gear.
 * It becomes a unit gear with Might equal to its Energy cost until you choose
 * another gear with me."
 */
export const ORIANNA_LADY_OF_CLOCKWORK: CardScript = {
  name: "Orianna - Lady of Clockwork",
  abilities: [
    {
      id: "mainPhaseChooseGear",
      kind: "triggered",
      optional: true,
      cost: { energy: 1 },
      trigger: { event: "phaseStarted", phase: "main", player: "you" },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "gear", controller: "friendly" },
            count: { exact: 1 },
            bind: "gear",
          },
          { kind: "becomeUnitGear", target: { bound: "gear" } },
        ],
      },
    },
  ],
};
