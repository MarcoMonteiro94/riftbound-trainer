import type { CardScript } from "../schema";

/**
 * "[Action]. Choose a friendly unit. It deals damage equal to its Might split
 * among enemy units at battlefields. Then for each unit this kills, do this:
 * Gain 1 XP." The condition is decided in the Cleanup (#1422): a death
 * replaced by Sett - The Boss or Unlicensed Armory gives no XP.
 */
export const ALPHA_STRIKE: CardScript = {
  name: "Alpha Strike",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "unit",
      },
      {
        kind: "split",
        filter: { type: "unit", controller: "enemy", location: "battlefield" },
        total: { mightOf: { bound: "unit" } },
        bind: "targets",
      },
      { kind: "deal", split: { bound: "targets" }, bindLethal: "killed" },
      {
        kind: "if",
        condition: { kind: "dealtLethal", bound: "killed" },
        then: { kind: "doThis", step: { kind: "gainXp", amount: 1 } },
      },
    ],
  },
};
