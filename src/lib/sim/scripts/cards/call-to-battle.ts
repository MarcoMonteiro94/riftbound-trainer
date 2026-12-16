import type { CardScript } from "../schema";

/**
 * "Move a unit you control to a battlefield you control. Then, choose an
 * opponent. They move a unit they control to the same battlefield."
 */
export const CALL_TO_BATTLE: CardScript = {
  name: "Call to Battle",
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
        kind: "choose",
        filter: { type: "battlefield", controller: "friendly" },
        count: { exact: 1 },
        bind: "field",
      },
      { kind: "move", units: { bound: "unit" }, to: { bound: "field" } },
      { kind: "choosePlayer", among: "opponent", bind: "opp" },
      {
        kind: "choose",
        when: "resolution",
        chooser: { boundPlayer: { bound: "opp" } },
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "theirUnit",
      },
      {
        kind: "move",
        units: { bound: "theirUnit" },
        to: { bound: "field" },
        actor: { boundPlayer: { bound: "opp" } },
      },
    ],
  },
};
