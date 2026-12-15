import type { CardScript } from "../schema";

/** "When this is played, discarded, or killed, draw 1." */
export const SCRAPHEAP: CardScript = {
  name: "Scrapheap",
  abilities: [
    {
      id: "onPlayDraw",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "draw", amount: 1 },
    },
    {
      id: "onDiscardDraw",
      kind: "triggered",
      zone: "trash",
      trigger: { event: "discarded", filter: { self: true } },
      effect: { kind: "draw", amount: 1 },
    },
    {
      id: "onKilledDraw",
      kind: "triggered",
      trigger: { event: "unitKilled", filter: { self: true } },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
