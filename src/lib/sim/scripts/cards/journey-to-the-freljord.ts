import type { CardScript } from "../schema";

/**
 * "Reveal a [Mighty] unit from your collection that's within your Domains. Put
 * it into your hand. (A unit is Mighty while it has 5+ Might.)"
 *
 * The collection is the owner's `collection` zone (cards outside the game, set
 * at deck construction); the filter reads the unit's printed Might (711) and the
 * controller's Legend identity.
 */
export const JOURNEY_TO_THE_FRELJORD: CardScript = {
  name: "Journey to the Freljord",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: {
          type: "unit",
          zone: "collection",
          owner: "friendly",
          mighty: true,
          withinDomains: true,
        },
        count: { exact: 1 },
        when: "resolution",
        bind: "found",
      },
      { kind: "reveal", target: { bound: "found" }, bind: "shown" },
      { kind: "returnToHand", target: { bound: "shown" } },
    ],
  },
};
