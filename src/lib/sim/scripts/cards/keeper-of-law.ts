import type { CardScript } from "../schema";

/**
 * "I cost :rb_energy_2::rb_rune_order: less if you control a battlefield with
 * exactly two units there."
 *
 * A condição pergunta se existe um battlefield controlado pelo jogador com
 * exatamente duas unidades ali (de qualquer controlador). Os dois efeitos de
 * `modifyCost` aplicam o desconto de 2 Energy e 1 Power (356.4.c).
 */
export const KEEPER_OF_LAW: CardScript = {
  name: "Keeper of Law",
  abilities: [
    {
      id: "costLessWithTwoUnitsOnControlledBattlefield",
      kind: "passive",
      condition: {
        kind: "battlefieldWithUnits",
        whose: "you",
        filter: { type: "unit" },
        compare: { op: "eq", value: 2 },
      },
      effects: [
        {
          affects: "self",
          op: {
            kind: "modifyCost",
            discount: { component: "energy", amount: 2 },
          },
          duration: "whileSourceOnBoard",
        },
        {
          affects: "self",
          op: {
            kind: "modifyCost",
            discount: { component: "power", amount: 1 },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
