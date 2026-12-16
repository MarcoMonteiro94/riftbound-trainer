import type { CardScript } from "../schema";

/** "Units you play to battlefields you control enter ready." */
export const RIVEN_THE_EXILE: CardScript = {
  name: "Riven - The Exile",
  abilities: [
    {
      id: "unitsPlayedToControlledBattlefieldEnterReady",
      kind: "replacement",
      event: "enterBoard",
      filter: { type: "unit", controller: "friendly", playedTo: "battlefield" },
      condition: { kind: "controlEventBattlefield", whose: "you" },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    },
  ],
};
