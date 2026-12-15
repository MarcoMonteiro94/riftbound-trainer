import type { CardScript } from "../schema";

/**
 * "Look at the top 5 cards of your Main Deck. You may banish a unit or gear
 * from among them and play it, reducing its Energy cost by [5]. Recycle the
 * rest. Then you may do this: Empower it."
 */
export const WILD_CLAW: CardScript = {
  name: "Wild Claw",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "look", amount: 5, bind: "looked" },
      {
        kind: "chooseFromLooked",
        from: { bound: "looked" },
        filter: { type: ["unit", "gear"] },
        count: { upTo: 1 },
        bind: "chosen",
      },
      { kind: "banish", target: { bound: "chosen" }, bind: "banished" },
      {
        kind: "playCardFrom",
        from: "banishment",
        filter: { type: ["unit", "gear"], in: { bound: "banished" } },
        cost: { discount: { component: "energy", amount: 5 } },
        bind: "played",
      },
      { kind: "recycle", target: { bound: "looked" } },
      {
        kind: "if",
        condition: { kind: "bound", bound: "played" },
        then: {
          kind: "doThis",
          may: true,
          step: { kind: "empower", target: { bound: "played" } },
        },
      },
    ],
  },
};
