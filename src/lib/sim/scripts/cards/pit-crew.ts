import type { CardScript } from "../schema";

/** "When you play a gear, ready me." */
export const PIT_CREW: CardScript = {
  name: "Pit Crew",
  abilities: [
    {
      id: "onPlayGearReady",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { type: "gear", controller: "friendly" } },
      effect: { kind: "ready", target: "self" },
    },
  ],
};
