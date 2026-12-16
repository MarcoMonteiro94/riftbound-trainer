import type { CardScript } from "../schema";

/**
 * "[Action]. For each friendly unit, you may spend its buff to ready it. Then
 * buff all friendly units."
 *
 * O jogador escolhe qualquer número de unidades amigas com buff; cada uma
 * escolhida perde o buff e é readiada, e depois todas as unidades amigas são
 * buffadas (as que já tinham buff não recebem outro, 427.1.b.1).
 */
export const OVERT_OPERATION: CardScript = {
  name: "Overt Operation",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        when: "resolution",
        filter: { type: "unit", controller: "friendly", buffed: true },
        count: "anyNumber",
        bind: "spent",
      },
      {
        kind: "spendCounter",
        target: { bound: "spent" },
        counter: "buff",
        amount: { bound: "spent" },
      },
      { kind: "ready", target: { bound: "spent" } },
      { kind: "buff", target: { type: "unit", controller: "friendly" } },
    ],
  },
};
