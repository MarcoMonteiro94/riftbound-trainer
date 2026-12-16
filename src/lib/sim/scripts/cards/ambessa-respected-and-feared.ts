import type { CardScript } from "../schema";

/**
 * "[Empower] :rb_energy_1::rb_rune_order::rb_rune_order:. [Empowered][>] I have
 * [Assault 2]. [Empowered][>] When I attack, kill an enemy unit here with less
 * Might than me."
 */
export const AMBESSA_RESPECTED_AND_FEARED: CardScript = {
  name: "Ambessa - Respected and Feared",
  abilities: [],
  keywords: [
    { id: "empower", value: { energy: 1, power: ["order", "order"] } },
    {
      id: "empowered",
      ability: {
        id: "empoweredAssault",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "grantKeyword", keyword: { id: "assault", value: 2 } },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
    {
      id: "empowered",
      ability: {
        id: "empoweredAttackKill",
        kind: "triggered",
        trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
        effect: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: {
                type: "unit",
                controller: "enemy",
                location: "here",
                mightBelowSource: true,
              },
              count: { exact: 1 },
              bind: "enemy",
            },
            { kind: "kill", target: { bound: "enemy" } },
          ],
        },
      },
    },
  ],
};
