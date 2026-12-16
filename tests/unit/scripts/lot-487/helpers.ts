export * from "../lot-341/helpers";

import type { CardDefinition, CardInstanceId } from "@/lib/sim/engine";
import type { Game } from "../lot-341/helpers";

/** A unit definition with explicit Might and domain, for targets and combatants. */
export const dummy = (
  id: string,
  might: number,
  domains: CardDefinition["domains"] = ["body"],
) => ({
  id,
  name: id,
  type: "unit" as const,
  domains,
  energyCost: 0,
  powerCost: [],
  might,
  tags: [],
});

/** A zero-cost spell definition; the script supplies the effect. */
export const spellDef = (id: string, name: string): CardDefinition => ({
  id,
  name,
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  keywords: [{ id: "reaction" }],
});

export type AssignOption = {
  total: number;
  targets: { id: CardInstanceId; lethalRemaining: number | null }[];
};

/** Answers combat damage assignments and other decisions until the Combat settles. */
function autoAssignment(option: AssignOption): Record<string, number> {
  const result: Record<string, number> = {};
  const ordered = [...option.targets].sort((a, b) => {
    const pa = (a as { priority?: number }).priority ?? 0;
    const pb = (b as { priority?: number }).priority ?? 0;
    return pa - pb;
  });
  let left = option.total;
  for (const target of ordered) {
    if (target.lethalRemaining === null || left === 0) continue;
    const give = Math.min(left, target.lethalRemaining);
    result[target.id] = give;
    left -= give;
  }
  const sink = ordered.find((target) => target.lethalRemaining !== null) ?? ordered[0];
  if (sink !== undefined && left > 0) result[sink.id] = (result[sink.id] ?? 0) + left;
  return result;
}

export function finishCombat(
  game: Game,
  pick: (option: AssignOption, seat: "p1" | "p2") => Record<string, number> = (option) =>
    autoAssignment(option),
) {
  for (let guard = 0; guard < 60; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision?.kind === "assignCombatDamage") {
      const [option] = decision.options as unknown as AssignOption[];
      game.decide(pick(option!, decision.seat));
      continue;
    }
    if (decision?.kind === "yesNo") {
      game.decide(true);
      continue;
    }
    if (decision?.kind === "chooseObjects") {
      game.decide([decision.options[0] as CardInstanceId]);
      continue;
    }
    if (decision !== null) throw new Error(`Unexpected decision ${decision.kind}`);
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    const focus = game.state.showdown?.focus;
    if (game.state.showdown !== null && focus) {
      game.apply({ type: "passFocus", seat: focus });
      continue;
    }
    break;
  }
}

/** Attacker at battlefield 0 with defenders already there; closes Focus to the damage step. */
export function startCombat(game: Game) {
  const focus = game.state.showdown?.focus;
  if (focus) game.apply({ type: "passFocus", seat: focus });
  const next = game.state.showdown?.focus;
  if (next) game.apply({ type: "passFocus", seat: next });
}
