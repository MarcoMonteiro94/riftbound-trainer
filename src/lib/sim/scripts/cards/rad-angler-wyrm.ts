import type { CardScript } from "../schema";

/**
 * "[Deflect]. [E]: Choose an opponent. They must move a unit they control to
 * my battlefield."
 */
export const ANGLER_WYRM: CardScript = {
  name: "Angler Wyrm",
  abilities: [
    {
      id: "exhaustChooseOpponentMoveUnit",
      kind: "activated",
      condition: { kind: "source", filter: { location: "hereBattlefield" } },
      cost: { exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choosePlayer", among: "opponent", bind: "opp" },
          {
            kind: "choose",
            when: "resolution",
            chooser: { boundPlayer: { bound: "opp" } },
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "unit",
          },
          {
            kind: "move",
            units: { bound: "unit" },
            to: "here",
            actor: { boundPlayer: { bound: "opp" } },
          },
        ],
      },
    },
  ],
  keywords: [{ id: "deflect" }],
};
