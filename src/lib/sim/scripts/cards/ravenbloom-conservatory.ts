import type { CardScript } from "../schema";

/**
 * "When you defend here, reveal the top card of your Main Deck. If it's a
 * spell, put it in your hand. Otherwise, recycle it."
 */
export const RAVENBLOOM_CONSERVATORY: CardScript = {
  name: "Ravenbloom Conservatory",
  abilities: [
    {
      id: "onDefendRevealSpell",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "defender", player: "opponent", here: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "reveal", amount: 1, bind: "revealed" },
          {
            kind: "chooseFromLooked",
            from: { bound: "revealed" },
            filter: { type: "spell" },
            count: { exact: 1 },
            bind: "chosen",
          },
          { kind: "moveLooked", target: { bound: "chosen" }, to: "hand" },
          { kind: "recycle", target: { bound: "revealed" } },
        ],
      },
    },
  ],
};
