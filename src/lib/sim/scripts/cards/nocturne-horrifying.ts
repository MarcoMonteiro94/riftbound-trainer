import type { CardScript } from "../schema";

const banishAndPlay = {
  kind: "sequence",
  steps: [
    { kind: "banish", target: { bound: "it" }, bind: "banished" },
    {
      kind: "may",
      step: {
        kind: "playCardFrom",
        from: "banishment",
        filter: { in: { bound: "banished" } },
        cost: { replaceBase: { power: ["A"] } },
        location: "chosen",
      },
    },
  ],
} as const;

/**
 * "[Ganking]. As you look at or reveal me from the top of your deck, you may
 * banish me. If you do, you may play me for [A]." (errata, #1405). The banish
 * is the trigger's first step; the look itself is not a replaceable event.
 */
export const NOCTURNE_HORRIFYING: CardScript = {
  name: "Nocturne - Horrifying",
  abilities: (["looked", "revealed"] as const).map((event) => ({
    id: `${event}PlayMe`,
    kind: "triggered" as const,
    zone: "mainDeck" as const,
    trigger: { event, filter: { self: true }, player: "you" as const },
    optional: true,
    effect: banishAndPlay,
  })),
  keywords: [{ id: "ganking" }],
};
