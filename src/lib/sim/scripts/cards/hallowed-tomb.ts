import type { CardScript } from "../schema";

/**
 * "When you hold here, you may return your Chosen Champion from your trash to
 * your Champion Zone if it is empty."
 */
export const HALLOWED_TOMB: CardScript = {
  name: "Hallowed Tomb",
  abilities: [
    {
      id: "holdReturnChampion",
      kind: "triggered",
      trigger: {
        event: "scored",
        method: "hold",
        player: "you",
        here: true,
        condition: {
          kind: "all",
          conditions: [
            {
              kind: "count",
              filter: { zone: "championZone", owner: "friendly" },
              compare: { op: "eq", value: 0 },
            },
            {
              kind: "count",
              filter: { zone: "trash", owner: "friendly", chosenChampion: true },
              compare: { op: "gte", value: 1 },
            },
          ],
        },
      },
      optional: true,
      effect: {
        kind: "returnToChampionZone",
        target: { type: "unit", zone: "trash", owner: "friendly", chosenChampion: true },
      },
    },
  ],
};
