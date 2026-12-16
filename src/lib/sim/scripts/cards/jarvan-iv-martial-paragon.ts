import type { CardScript } from "../schema";

/**
 * "Your gear with [Deploy] have [Action]. When I conquer, if there is a
 * friendly gear with [Deploy] here, channel 1 rune exhausted."
 */
export const JARVAN_IV_MARTIAL_PARAGON: CardScript = {
  name: "Jarvan IV - Martial Paragon",
  abilities: [
    {
      id: "deployGearInHandHasAction",
      kind: "passive",
      effects: [
        {
          affects: { type: "gear", controller: "friendly", zone: "hand", keyword: "deploy" },
          op: { kind: "grantKeyword", keyword: { id: "action" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "onConquerChannelWithDeployGearHere",
      kind: "triggered",
      trigger: {
        event: "scored",
        method: "conquer",
        filter: { self: true },
        condition: {
          kind: "countAtLocation",
          filter: { type: "gear", controller: "friendly", keyword: "deploy" },
          compare: { op: "gte", value: 1 },
        },
      },
      effect: { kind: "channel", amount: 1, exhausted: true },
    },
  ],
};
