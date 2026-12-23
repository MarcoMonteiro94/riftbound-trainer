import type { CardScript } from "../schema";

/**
 * "When I move to a battlefield, look at the top 3 cards of your Main Deck. You
 * may reveal a unit from among them and draw it. Recycle the rest.
 * [Deathknell][>] Play a unit from your hand to your base, ignoring its Energy
 * cost."
 */
export const RIFT_HERALD: CardScript = {
  name: "Rift Herald",
  abilities: [
    {
      id: "onMoveLookUnit",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true, location: "battlefield" } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "look", amount: 3, bind: "looked" },
          {
            kind: "chooseFromLooked",
            from: { bound: "looked" },
            filter: { type: "unit" },
            count: { upTo: 1 },
            bind: "chosen",
            action: "draw",
          },
          { kind: "moveLooked", target: { bound: "chosen" }, to: "hand", reveal: true },
          { kind: "recycle", target: { bound: "looked" } },
        ],
      },
    },
  ],
  keywords: [
    {
      id: "deathknell",
      ability: {
        id: "deathknellPlayUnit",
        kind: "triggered",
        trigger: { event: "unitKilled", filter: { self: true } },
        effect: {
          kind: "playCardFrom",
          from: "hand",
          filter: { type: "unit" },
          cost: { ignore: { energy: true } },
          location: "base",
        },
      },
    },
  ],
};
