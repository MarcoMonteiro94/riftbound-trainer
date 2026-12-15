import type { CardScript } from "../schema";

/**
 * "[Temporary]. When you play this, play a ready 3 :rb_might: Sprite unit token
 * with [Temporary] to your base. [Deathknell][>] Repeat this gear's play effect."
 */
export const SPRITE_FOUNTAIN: CardScript = {
  name: "Sprite Fountain",
  abilities: [
    {
      id: "onPlaySprite",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "playToken",
        token: "Sprite",
        count: 1,
        location: "base",
        exhausted: false,
        keywords: [{ id: "temporary" }],
      },
    },
  ],
  keywords: [
    { id: "temporary" },
    {
      id: "deathknell",
      ability: {
        id: "deathknellRepeatPlayEffect",
        kind: "triggered",
        trigger: { event: "unitKilled", filter: { self: true } },
        effect: {
          kind: "playToken",
          token: "Sprite",
          count: 1,
          location: "base",
          exhausted: false,
          keywords: [{ id: "temporary" }],
        },
      },
    },
  ],
};
