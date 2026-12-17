import type { CardScript } from "../schema";

/**
 * "You may play me to any battlefield. As I enter, put two +1 Might counters on me for each
 * friendly gear that died this turn. [Deflect 3]. I can't move from battlefields."
 */
export const PILTOVAN_DEMOLISHER: CardScript = {
  name: "Piltovan Demolisher",
  abilities: [
    {
      id: "playToAnyBattlefield",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "permission", toLocation: "battlefield", types: ["unit"] },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "enterWithMightCounters",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      mode: "as",
      replaceWith: [
        {
          kind: "addCounter",
          target: "self",
          counter: "might",
          amount: {
            multiply: { factor: 2, amount: { turnCount: { event: "gearDied", whose: "you" } } },
          },
        },
      ],
    },
    {
      id: "cantMoveFromBattlefields",
      kind: "passive",
      condition: { kind: "source", filter: { location: "battlefield" } },
      effects: [
        {
          affects: "self",
          op: { kind: "restriction", action: "move" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "deflect", value: 3 }],
};
