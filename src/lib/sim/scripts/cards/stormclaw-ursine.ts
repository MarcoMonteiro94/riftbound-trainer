import type { CardScript } from "../schema";

/** "[Tank]. When you play me, channel 1 rune exhausted." */
export const STORMCLAW_URSINE: CardScript = {
  name: "Stormclaw Ursine",
  abilities: [
    {
      id: "onPlayChannel",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "channel", amount: 1, exhausted: true },
    },
  ],
  keywords: [{ id: "tank" }],
};
