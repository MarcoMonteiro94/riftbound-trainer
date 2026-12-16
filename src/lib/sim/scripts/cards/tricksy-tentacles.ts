import type { CardScript } from "../schema";

/**
 * "Move any number of enemy units with the same controller and a total Might
 * of 8 or less to a single location."
 *
 * Em dois assentos todos os inimigos têm o mesmo controlador (o oponente);
 * "any number" com teto de Might e um único destino escolhido no Move.
 */
export const TRICKSY_TENTACLES: CardScript = {
  name: "Tricksy Tentacles",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: "anyNumber",
        maxTotalMight: 8,
        bind: "units",
      },
      { kind: "move", units: { bound: "units" }, to: "chosen" },
    ],
  },
};
