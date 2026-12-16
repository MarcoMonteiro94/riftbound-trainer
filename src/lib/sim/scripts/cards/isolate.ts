import type { CardScript } from "../schema";

/**
 * "Move an enemy unit from a battlefield to its base. Then, if there's an
 * enemy unit alone at that battlefield, draw 1."
 *
 * O battlefield é escolhido com o alvo da unidade para continuar vinculado
 * depois do Move: a condição lê "naquele battlefield" por `at: { bound }`.
 */
export const ISOLATE: CardScript = {
  name: "Isolate",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "battlefield", occupiedByUnits: "enemy" },
        count: { exact: 1 },
        bind: "field",
      },
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy", at: { bound: "field" } },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "move", units: { bound: "unit" }, to: { baseOf: { bound: "unit" } } },
      {
        kind: "if",
        condition: {
          kind: "count",
          filter: {
            type: "unit",
            controller: "enemy",
            alone: true,
            at: { bound: "field" },
          },
          compare: { op: "gte", value: 1 },
        },
        then: { kind: "draw", amount: 1 },
      },
    ],
  },
};
