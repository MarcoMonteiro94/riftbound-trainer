import type { CardScript } from "../schema";

/**
 * "Move an enemy unit to a battlefield where you have units. If you have
 * exactly two units there, they each get +1 :rb_might: this turn.
 * [Flow] :rb_energy_5::rb_rune_rainbow::rb_rune_rainbow:"
 *
 * O destino é escolhido no Move (`to: "chosen"` com filtro de battlefield
 * ocupado por unidades suas), não como alvo; "there" é o local da unidade
 * movida (`atLocationOf`), e a condição exige que ela esteja num battlefield
 * com exatamente duas unidades suas.
 */
export const SHADOW_DASH: CardScript = {
  name: "Shadow Dash",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "enemy",
      },
      {
        kind: "move",
        units: { bound: "enemy" },
        to: "chosen",
        filter: { type: "battlefield", occupiedByUnits: "friendly" },
      },
      {
        kind: "if",
        condition: {
          kind: "all",
          conditions: [
            {
              kind: "count",
              filter: { in: { bound: "enemy" }, location: "battlefield" },
              compare: { op: "gte", value: 1 },
            },
            {
              kind: "countAtLocation",
              atLocationOf: { bound: "enemy" },
              filter: { type: "unit", controller: "friendly" },
              compare: { op: "eq", value: 2 },
            },
          ],
        },
        then: {
          kind: "giveMight",
          target: {
            type: "unit",
            controller: "friendly",
            atLocationOf: { bound: "enemy" },
          },
          amount: 1,
          duration: "thisTurn",
        },
      },
    ],
  },
  keywords: [{ id: "flow", value: { energy: 5, power: ["A", "A"] } }],
};
