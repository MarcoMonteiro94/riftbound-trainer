import type { CardScript } from "../schema";

/**
 * "[Action]. Deal 3 to a unit at a battlefield. If this kills it, do this:
 * draw 1." (errata oficial)
 *
 * Lethal damage only kills at the Cleanup (323.4), so "If this kills it" is
 * the condition of the Reflexive Trigger (388.2, 388.3): it is decided when
 * the Cleanup kills the unit or a replacement saves it (#1422). A death
 * replaced (Guardian Angel, Sett - The Boss, Unlicensed Armory; 370.1.a.1) is
 * not "killed" (429.5.c), and the draw only enters the Chain when the kill
 * happens.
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
        then: { kind: "doThis", step: { kind: "draw", amount: 1 } },
      },
    ],
  },
};
