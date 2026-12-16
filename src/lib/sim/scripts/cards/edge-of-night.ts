import type { CardScript } from "../schema";

/**
 * "[Hidden]. When you play this from face down, attach it to a unit you
 * control here. [Equip] :rb_rune_chaos:."
 */
export const EDGE_OF_NIGHT: CardScript = {
  name: "Edge of Night",
  abilities: [
    {
      id: "onPlayFromFacedownAttach",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: { kind: "playOrigin", origin: "facedown" },
      },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly", location: "here" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "attach", card: "self", to: { bound: "unit" } },
        ],
      },
    },
  ],
  keywords: [{ id: "hidden" }, { id: "equip", value: { power: ["chaos"] } }],
};
