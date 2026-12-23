import type { CardScript } from "../schema";

/**
 * "[1][order], [exhaust]: Kill a friendly unit. Look at the top 5 cards of your
 * Main Deck. You may banish a unit from among them that has Might up to 1 more
 * than the killed unit and play it, ignoring its cost. Then recycle the rest."
 */
export const BAITED_HOOK: CardScript = {
  name: "Baited Hook",
  abilities: [
    {
      id: "killLookPlay",
      kind: "activated",
      cost: { energy: 1, power: ["order"], exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "killed",
          },
          { kind: "kill", target: { bound: "killed" } },
          { kind: "look", amount: 5, bind: "looked" },
          {
            kind: "chooseFromLooked",
            from: { bound: "looked" },
            filter: {
              type: "unit",
              mightVsBound: { op: "lte", bound: { bound: "killed" }, offset: 1 },
            },
            count: { upTo: 1 },
            bind: "chosen",
            action: "play",
          },
          { kind: "banish", target: { bound: "chosen" }, bind: "banished" },
          {
            kind: "playCardFrom",
            from: "banishment",
            filter: { type: "unit", in: { bound: "banished" } },
            cost: { ignore: { all: true } },
          },
          { kind: "recycle", target: { bound: "looked" } },
        ],
      },
    },
  ],
};
