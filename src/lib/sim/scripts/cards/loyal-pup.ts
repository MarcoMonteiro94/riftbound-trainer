import type { CardScript } from "../schema";

/**
 * "When you defend at a battlefield, you may move me there." The trigger names
 * the opponent as the attacker (you are the defender) and binds the event's
 * battlefield as "it" for the Move.
 */
export const LOYAL_PUP: CardScript = {
  name: "Loyal Pup",
  abilities: [
    {
      id: "onDefendMoveThere",
      kind: "triggered",
      trigger: {
        event: "combatStarted",
        player: "opponent",
        filter: { type: "battlefield" },
      },
      effect: {
        kind: "may",
        step: { kind: "move", units: "self", to: { bound: "it" } },
      },
    },
  ],
};
