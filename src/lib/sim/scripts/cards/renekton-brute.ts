import type { CardScript } from "../schema";

/**
 * ":rb_energy_1:: Give me +1 :rb_might: this turn. When my Might becomes 10 or
 * more, empower me. (I become Empowered if I'm not already.)
 * [Empowered][>] I have [Deflect] and [Ganking]."
 */
export const RENEKTON_BRUTE: CardScript = {
  name: "Renekton - Brute",
  abilities: [
    {
      id: "giveMight",
      kind: "activated",
      cost: { energy: 1 },
      effect: { kind: "giveMight", target: "self", amount: 1, duration: "thisTurn" },
    },
    {
      id: "onMightReachesTen",
      kind: "triggered",
      trigger: { event: "mightChanged", filter: { self: true }, mightAtLeast: 10 },
      effect: { kind: "empower", target: "self" },
    },
  ],
  keywords: [
    {
      id: "empowered",
      ability: {
        id: "empoweredDeflectGanking",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "grantKeyword", keyword: { id: "deflect" } },
            duration: "whileSourceOnBoard",
          },
          {
            affects: "self",
            op: { kind: "grantKeyword", keyword: { id: "ganking" } },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
};
