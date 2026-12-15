import type { CardScript } from "../schema";

/**
 * "[Deflect 2]. When I attack, deal 5 damage split among any number of enemy units here."
 */
export const VOLIBEAR_FURIOUS: CardScript = {
  name: "Volibear - Furious",
  abilities: [
    {
      id: "onAttackSplitDamage",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "split",
            filter: { type: "unit", controller: "enemy", location: "here" },
            total: 5,
            bind: "targets",
          },
          { kind: "deal", split: { bound: "targets" } },
        ],
      },
    },
  ],
  keywords: [{ id: "deflect", value: 2 }],
};
