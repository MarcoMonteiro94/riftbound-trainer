import type { CardScript } from "../schema";

/** "[Equip] :rb_energy_1::rb_rune_fury:." */
// Effect Text (136) da unidade equipada: At the end of your turn, if I didn't conquer this turn, unattach this and deal 4 to me.
export const BLIGHTED_BATTLEAXE: CardScript = {
  name: "Blighted Battleaxe",
  abilities: [],
  keywords: [{ id: "equip", value: { energy: 1, power: ["fury"] } }],
  effectText: [
    {
      id: "attachedEndOfTurnBackfire",
      kind: "triggered",
      trigger: {
        event: "stepStarted",
        step: "ending",
        player: "you",
        // "If I didn't conquer this turn": o battlefield onde estou não foi conquistado no turno.
        condition: {
          kind: "not",
          condition: {
            kind: "count",
            filter: { type: "battlefield", atSourceBattlefield: true, conqueredThisTurn: true },
            compare: { op: "gte", value: 1 },
          },
        },
      },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "detach", card: { bound: "linkSource" } },
          { kind: "deal", target: "self", amount: 4 },
        ],
      },
    },
  ],
};
