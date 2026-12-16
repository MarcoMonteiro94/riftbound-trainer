export * from "../lot-351/helpers";

import { spellDef } from "../lot-351/helpers";

/** A free spell that kills the one unit the caster picks. */
export const killSpell = spellDef("lot573-kill", {
  kind: "sequence",
  steps: [
    { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "victim" },
    { kind: "kill", target: { bound: "victim" } },
  ],
});

/** A free spell that kills the one gear the caster picks. */
export const killGearSpell = spellDef("lot573-kill-gear", {
  kind: "sequence",
  steps: [
    { kind: "choose", filter: { type: "gear" }, count: { exact: 1 }, bind: "victim" },
    { kind: "kill", target: { bound: "victim" } },
  ],
});

import type { Game } from "../lot-351/helpers";

/** Answers every decision (yes/no with `accept`, anything else with its first option) until the Chain is empty. */
export function driveAuto(game: Game, accept = true) {
  for (let guard = 0; guard < 40; guard++) {
    const decision = game.state.pendingDecision;
    if (decision === null) {
      if (game.state.chain.items.length === 0) return;
      game.passBoth();
      continue;
    }
    if (decision.kind === "yesNo") game.decide(accept);
    else game.decide([(decision.options as readonly string[])[0]!]);
  }
  throw new Error("driveAuto did not settle");
}

import type { CardDefinition } from "@/lib/sim/engine";

/** A plain gear with the given Energy cost. */
export const gearDef = (id: string, energyCost = 0): CardDefinition => ({
  id,
  name: id,
  type: "gear",
  domains: ["body"],
  energyCost,
  powerCost: [],
  tags: [],
});
