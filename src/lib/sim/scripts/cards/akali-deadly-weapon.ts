import type { CardScript } from "../schema";

/**
 * "[Empower] :rb_energy_2::rb_rune_fury:. When I move, you may deal 1 to a
 * unit at a battlefield I moved to or from. If I'm [Empowered], deal 2
 * instead. [Empowered][>] I have +1 :rb_might:."
 */
export const AKALI_DEADLY_WEAPON: CardScript = {
  name: "Akali - Deadly Weapon",
  abilities: [
    {
      id: "onMoveMayDealToMovedBattlefield",
      kind: "triggered",
      optional: true,
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: {
              type: "unit",
              location: "battlefield",
              atEventLocation: "either",
            },
            count: { exact: 1 },
            bind: "unit",
          },
          {
            kind: "if",
            condition: { kind: "sourceEmpowered" },
            then: { kind: "deal", target: { bound: "unit" }, amount: 2 },
            else: { kind: "deal", target: { bound: "unit" }, amount: 1 },
          },
        ],
      },
    },
  ],
  keywords: [
    { id: "empower", value: { energy: 2, power: ["fury"] } },
    {
      id: "empowered",
      ability: {
        id: "empoweredMight",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "modifyMight", amount: 1 },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
};
