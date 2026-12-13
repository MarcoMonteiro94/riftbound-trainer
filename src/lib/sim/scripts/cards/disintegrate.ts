import type { CardScript } from "../schema";

/**
 * "[Action]. Deal 3 to a unit at a battlefield. If this kills it, draw 1."
 * Lethal damage only kills at the Cleanup (323.4), so the condition reads whether this Deal
 * left the unit with lethal damage (`bindLethal` + `dealtLethal`, #148).
 */
export const DISINTEGRATE: CardScript = {
  name: "Disintegrate",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", location: "battlefield" },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "deal", target: { bound: "target" }, amount: 3, bindLethal: "killed" },
      {
        kind: "if",
        condition: { kind: "dealtLethal", bound: "killed" },
        then: { kind: "draw", amount: 1 },
      },
    ],
  },
};
