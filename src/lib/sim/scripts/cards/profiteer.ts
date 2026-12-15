import type { CardScript } from "../schema";

/**
 * "When you play me, you may disempower something you control to empower a
 * legend, unit, or gear." Disempowering a non-Empowered object does nothing (443.1.a.1), so the
 * `disempower` step is safe for any friendly legend, unit or gear.
 */
export const PROFITEER: CardScript = {
  name: "Profiteer",
  abilities: [
    {
      id: "onPlayMayDisempowerToEmpower",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      optional: true,
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: ["legend", "unit", "gear"], controller: "friendly" },
            count: { exact: 1 },
            bind: "disempowered",
          },
          { kind: "disempower", target: { bound: "disempowered" } },
          {
            kind: "choose",
            filter: { type: ["legend", "unit", "gear"] },
            count: { exact: 1 },
            bind: "empowered",
          },
          { kind: "empower", target: { bound: "empowered" } },
        ],
      },
    },
  ],
};
