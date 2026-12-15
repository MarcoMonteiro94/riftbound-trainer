import type { CardScript } from "../schema";

/** "When you play me, you may kill a gear." */
export const DISARMING_RAKE: CardScript = {
  name: "Disarming Rake",
  abilities: [
    {
      id: "onPlayMayKillGear",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            { kind: "choose", filter: { type: "gear" }, count: { exact: 1 }, bind: "gear" },
            { kind: "kill", target: { bound: "gear" } },
          ],
        },
      },
    },
  ],
};
