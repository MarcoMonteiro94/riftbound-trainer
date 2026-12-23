import type { CardScript } from "../schema";

/**
 * "[Action]. Deal 3 to a unit at a battlefield. If this kills it, do this:
 * draw 1." (errata oficial)
 * Lethal damage only kills at the Cleanup (323.4), so the condition reads whether this Deal
 * left the unit with lethal damage (`bindLethal` + `dealtLethal`, #148) that would be killed:
 * a death replaced (Guardian Angel, 370.1.a.1) is not "killed" (429.5.c). The draw is a
 * Reflexive Trigger in its own Chain item (388.2).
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
