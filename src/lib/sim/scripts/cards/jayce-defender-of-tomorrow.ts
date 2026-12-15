import type { CardScript } from "../schema";

/**
 * "[Empower] :rb_energy_2::rb_rune_rainbow::rb_rune_rainbow: (:rb_energy_2::rb_rune_rainbow::rb_rune_rainbow:: Empower me.)
 * :rb_energy_1:, :rb_exhaust:: Ready a gear.
 * [Empowered][>] :rb_energy_1:, :rb_exhaust:: Ready 2 gear."
 */
export const JAYCE_DEFENDER_OF_TOMORROW: CardScript = {
  name: "Jayce - Defender of Tomorrow",
  abilities: [
    {
      id: "readyGear",
      kind: "activated",
      cost: { energy: 1, exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "gear" }, count: { exact: 1 }, bind: "gear" },
          { kind: "ready", target: { bound: "gear" } },
        ],
      },
    },
  ],
  keywords: [
    { id: "empower", value: { energy: 2, power: ["A", "A"] } },
    {
      id: "empowered",
      ability: {
        id: "empoweredReadyTwoGear",
        kind: "activated",
        cost: { energy: 1, exhaustSelf: true },
        effect: {
          kind: "sequence",
          steps: [
            { kind: "choose", filter: { type: "gear" }, count: { upTo: 2 }, bind: "gear" },
            { kind: "ready", target: { bound: "gear" } },
          ],
        },
      },
    },
  ],
};
