import type { CardScript } from "../schema";

/**
 * "[Empower] [5][body]. [Empowered][>] When I attack or defend, choose a unit
 * here. Increase my Might to its Might this turn, then give me +1 :rb_might:
 * this turn."
 */
const EMPOWERED_DAME_TEXT = (role: "attacker" | "defender") => ({
  id: `empowered${role === "attacker" ? "Attack" : "Defend"}RaiseMight`,
  kind: "triggered" as const,
  trigger: { event: "combatStarted" as const, role, filter: { self: true } },
  effect: {
    kind: "sequence" as const,
    steps: [
      {
        kind: "choose" as const,
        filter: { type: "unit" as const, location: "here" as const },
        count: { exact: 1 },
        bind: "unit",
      },
      {
        kind: "raiseMightTo" as const,
        target: "self" as const,
        to: { bound: "unit" },
        duration: "thisTurn" as const,
      },
      {
        kind: "giveMight" as const,
        target: "self" as const,
        amount: 1,
        duration: "thisTurn" as const,
      },
    ],
  },
});

export const DAME_THE_DESPOILER: CardScript = {
  name: "Dame the Despoiler",
  abilities: [],
  keywords: [
    { id: "empower", value: { energy: 5, power: ["body"] } },
    { id: "empowered", ability: EMPOWERED_DAME_TEXT("attacker") },
    { id: "empowered", ability: EMPOWERED_DAME_TEXT("defender") },
  ],
};
