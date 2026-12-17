import type { CardScript } from "../schema";

/** "[Unique]. [Equip] :rb_rune_rainbow:." */
// Effect Text (136) da unidade equipada: When I attack or defend, deal 2 to all enemy units here.
export const FORGEFIRE_CAPE: CardScript = {
  name: "Forgefire Cape",
  abilities: [],
  keywords: [{ id: "unique" }, { id: "equip", value: { power: ["A"] } }],
  effectText: [
    {
      id: "attachedCombatSweep",
      kind: "triggered",
      trigger: { event: "combatStarted", filter: { self: true } },
      effect: {
        kind: "deal",
        target: { type: "unit", controller: "enemy", location: "here" },
        amount: 2,
      },
    },
  ],
};
