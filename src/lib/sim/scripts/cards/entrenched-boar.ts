import type { CardScript } from "../schema";

/**
 * "You may have me enter ready. If you do, I can't move this turn."
 */
export const ENTRENCHED_BOAR: CardScript = {
  name: "Entrenched Boar",
  abilities: [
    {
      id: "mayEnterReadyCantMove",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      mode: "as",
      may: true,
      replaceWith: [
        { kind: "modifyEntry", exhausted: false },
        {
          kind: "createDelayed",
          delayed: {
            window: { duration: "thisTurn" },
            ability: {
              id: "boarCantMoveThisTurn",
              kind: "passive",
              effects: [
                {
                  affects: "self",
                  op: { kind: "restriction", action: "move" },
                  duration: "thisTurn",
                },
              ],
            },
          },
        },
      ],
    },
  ],
};
