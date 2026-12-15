import type { CardScript } from "../schema";

/**
 * "[Assault 2]. When you kill a unit with a spell, you may pay [1][fury] to
 * play me from your trash."
 */
export const IMMORTAL_PHOENIX: CardScript = {
  name: "Immortal Phoenix",
  abilities: [
    {
      id: "onSpellKillPlayMe",
      kind: "triggered",
      zone: "trash",
      trigger: {
        event: "unitKilled",
        killer: "you",
        attributedTo: "spell",
      },
      optional: true,
      cost: { energy: 1, power: ["fury"] },
      effect: {
        kind: "playCardFrom",
        from: "trash",
        filter: { type: "unit", self: true },
        cost: { ignore: { all: true } },
      },
    },
  ],
  keywords: [{ id: "assault", value: 2 }],
};
