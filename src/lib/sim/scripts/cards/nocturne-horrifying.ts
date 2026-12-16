import type { CardScript } from "../schema";

/**
 * "[Ganking] (I can move from battlefield to battlefield.)
 * When you look at cards from the top of your deck (and don't draw them) and
 * see me, you may play me for :rb_rune_rainbow:."
 */
export const NOCTURNE_HORRIFYING: CardScript = {
  name: "Nocturne - Horrifying",
  abilities: [
    {
      id: "lookedPlayMe",
      kind: "triggered",
      zone: "mainDeck",
      trigger: { event: "looked", filter: { self: true }, player: "you" },
      optional: true,
      effect: {
        kind: "playCardFrom",
        from: "mainDeck",
        filter: { in: { bound: "it" } },
        cost: { replaceBase: { power: ["A"] } },
        location: "chosen",
      },
    },
  ],
  keywords: [{ id: "ganking" }],
};
