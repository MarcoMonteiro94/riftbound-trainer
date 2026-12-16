import type { CardScript } from "../schema";

/**
 * "[Action]. Kill a gear. Its controller plays a Gold gear token exhausted."
 */
export const AN_OFFER_YOU_CANT_REFUSE: CardScript = {
  name: "An Offer You Can't Refuse",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "gear" },
        count: { exact: 1 },
        bind: "gear",
      },
      { kind: "kill", target: { bound: "gear" }, bind: "killed" },
      {
        kind: "playToken",
        token: "Gold",
        count: 1,
        location: "base",
        exhausted: true,
        actor: { controllerOf: { bound: "killed" } },
      },
    ],
  },
};
