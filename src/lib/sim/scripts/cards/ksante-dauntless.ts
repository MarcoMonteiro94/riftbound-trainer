import type { CardScript } from "../schema";

const doubleShield = (role: "attacker" | "defender") => ({
  id: role === "attacker" ? "onAttackDoubleShield" : "onDefendDoubleShield",
  kind: "triggered" as const,
  trigger: { event: "combatStarted" as const, role, filter: { self: true } },
  effect: {
    kind: "sequence" as const,
    steps: [
      {
        kind: "choose" as const,
        filter: {
          type: "unit" as const,
          controller: "friendly" as const,
          location: "here" as const,
        },
        count: { exact: 1 },
        bind: "unit",
      },
      {
        kind: "double" as const,
        attribute: "shield" as const,
        target: { bound: "unit" },
        duration: "thisTurn" as const,
      },
    ],
  },
});

/**
 * "[Shield]. When I attack or defend, double the [Shield] of a unit you control
 * here this turn."
 */
export const KSANTE_DAUNTLESS: CardScript = {
  name: "K'Sante - Dauntless",
  abilities: [doubleShield("attacker"), doubleShield("defender")],
  keywords: [{ id: "shield" }],
};
