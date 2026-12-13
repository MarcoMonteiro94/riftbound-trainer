import type { CardScript } from "../schema";

/**
 * "Units here have [Ganking]." A passive keyword grant (layer 3) to every unit at this
 * battlefield, both sides'; Ganking itself is the Standard Move rule of `standard-move.ts` (810).
 */
export const WINDSWEPT_HILLOCK: CardScript = {
  name: "Windswept Hillock",
  abilities: [
    {
      id: "hereGanking",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", location: "here" },
          op: { kind: "grantKeyword", keyword: { id: "ganking" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
