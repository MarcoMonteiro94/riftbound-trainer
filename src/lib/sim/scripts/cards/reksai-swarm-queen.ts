import type { CardScript } from "../schema";

/**
 * "When I attack, you may reveal the top 2 cards of your Main Deck. You may
 * play one. Then recycle the rest. If the played card is a unit, you may play
 * it here."
 */
export const REKSAI_SWARM_QUEEN: CardScript = {
  name: "Rek'Sai - Swarm Queen",
  abilities: [
    {
      id: "onAttackRevealPlay",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      optional: true,
      effect: {
        kind: "sequence",
        steps: [
          { kind: "reveal", amount: 2, bind: "revealed" },
          {
            kind: "may",
            step: {
              kind: "playCardFrom",
              from: "mainDeck",
              filter: { in: { bound: "revealed" } },
              location: { kind: "here", additional: true },
            },
          },
          { kind: "recycle", target: { bound: "revealed" } },
        ],
      },
    },
  ],
};
