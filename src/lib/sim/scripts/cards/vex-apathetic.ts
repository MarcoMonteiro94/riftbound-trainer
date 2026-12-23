import type { CardScript } from "../schema";

/**
 * "[Deflect]. When an opponent plays a unit while I'm at a battlefield,
 * [Stun] it. They can't move it this turn."
 *
 * The move restriction is a Delayed Passive this turn on the bound unit, only
 * for its controller ("They", the opponent who played it): Vex's controller
 * can still move it (Charm).
 */
export const VEX_APATHETIC: CardScript = {
  name: "Vex - Apathetic",
  abilities: [
    {
      id: "stunUnitOpponentPlaysAtMyBattlefield",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        player: "opponent",
        filter: { type: "unit" },
        condition: { kind: "source", filter: { location: "battlefield" } },
      },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "stun", target: { bound: "it" } },
          {
            kind: "createDelayed",
            delayed: {
              window: { duration: "thisTurn" },
              ability: {
                id: "stunnedUnitCantMove",
                kind: "passive",
                effects: [
                  {
                    affects: { bound: "it" },
                    op: { kind: "restriction", action: "move", by: "controller" },
                    duration: "thisTurn",
                  },
                ],
              },
            },
          },
        ],
      },
    },
  ],
  keywords: [{ id: "deflect" }],
};
