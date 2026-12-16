import type { CardScript } from "../schema";

/**
 * "[Hidden]. [Ganking]. You may pay [fury] as an additional cost to play me.
 * When you play me, if you paid the additional cost, ready me and give me
 * +2 Might this turn."
 */
export const PYKE_DOCKSIDE_BUTCHER: CardScript = {
  name: "Pyke - Dockside Butcher",
  abilities: [
    {
      id: "onPlayPaidReadyAndBuffMight",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "ifYouDid",
        additional: "power",
        then: {
          kind: "sequence",
          steps: [
            { kind: "ready", target: "self" },
            { kind: "giveMight", target: "self", amount: 2, duration: "thisTurn" },
          ],
        },
      },
    },
  ],
  keywords: [{ id: "hidden" }, { id: "ganking" }],
  additionalCosts: [
    {
      id: "power",
      optional: true,
      cost: { power: ["fury"] },
    },
  ],
};
