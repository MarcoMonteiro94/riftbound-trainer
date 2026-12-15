import type { CardScript } from "../schema";

/**
 * "[Hidden]. Choose a battlefield. An opponent reveals their hand. You may
 * choose a unit from it. They play that unit to that battlefield, ignoring any
 * and all costs. When they do, [Stun] it."
 */
export const BONE_SKEWER: CardScript = {
  name: "Bone Skewer",
  abilities: [],
  keywords: [{ id: "hidden" }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "battlefield" },
        count: { exact: 1 },
        bind: "battlefield",
      },
      { kind: "choosePlayer", among: "opponent", bind: "opp" },
      { kind: "revealHand", who: { boundPlayer: { bound: "opp" } }, bind: "hand" },
      {
        kind: "chooseFromHand",
        who: { boundPlayer: { bound: "opp" } },
        filter: { type: "unit", in: { bound: "hand" } },
        count: { upTo: 1 },
        bind: "chosen",
      },
      {
        kind: "playCardFrom",
        from: "hand",
        who: { boundPlayer: { bound: "opp" } },
        actor: { boundPlayer: { bound: "opp" } },
        filter: { type: "unit", in: { bound: "chosen" } },
        cost: { ignore: { all: true } },
        location: { kind: "battlefield", at: { bound: "battlefield" }, force: true },
        bind: "played",
      },
      { kind: "doThis", step: { kind: "stun", target: { bound: "played" } } },
    ],
  },
};
