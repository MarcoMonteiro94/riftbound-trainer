import type { CardScript } from "../schema";

/** "[Deathknell] You may kill a unit or gear here." */
export const MOURNFUL_SPIRIT: CardScript = {
  name: "Mournful Spirit",
  abilities: [],
  keywords: [
    {
      id: "deathknell",
      ability: {
        id: "deathknellMayKillHere",
        kind: "triggered",
        optional: true,
        trigger: { event: "unitKilled", filter: { self: true } },
        effect: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: ["unit", "gear"], location: "here" },
              count: { exact: 1 },
              bind: "target",
            },
            { kind: "kill", target: { bound: "target" } },
          ],
        },
      },
    },
  ],
};
