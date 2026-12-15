/**
 * Bookkeeping for copy effects that end: `copyTraits` mutates the target's
 * `defId` (the engine reads it everywhere), so ending one restores the
 * snapshot stored on its continuous effect. `whileSourceAttached` effects end
 * when the source is detached (`detachCard`).
 */
import type { Draft } from "immer";
import type { CardInstanceId, ContinuousEffect, GameState, Seat } from "./types";

function isCardTarget(target: CardInstanceId | Seat): target is CardInstanceId {
  return target !== "p1" && target !== "p2";
}

function byTimestamp(a: ContinuousEffect, b: ContinuousEffect): number {
  return a.timestamp - b.timestamp || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** Restore copied traits for the effects that just ended (they are already out of `draft.effects`). */
export function restoreCopiedTraits(
  draft: Draft<GameState>,
  removed: readonly ContinuousEffect[],
): void {
  const targets = new Set<CardInstanceId>();
  for (const effect of removed) {
    if (effect.op.kind === "copyTraits" && isCardTarget(effect.target)) targets.add(effect.target);
  }
  for (const target of targets) {
    const card = draft.cards[target];
    if (!card) continue;
    const remaining = draft.effects
      .filter((effect) => effect.target === target && effect.op.kind === "copyTraits")
      .sort(byTimestamp);
    if (remaining.length > 0) {
      const latest = remaining[remaining.length - 1]!;
      if (latest.op.kind === "copyTraits") card.defId = latest.op.defId;
      continue;
    }
    const ended = removed
      .filter((effect) => effect.target === target && effect.op.kind === "copyTraits")
      .sort(byTimestamp);
    const first = ended[0];
    if (first?.op.kind === "copyTraits") card.defId = first.op.originalDefId;
  }
}

/** End every `whileSourceAttached` effect of `sourceId` (detach or leave the board). */
export function endAttachedEffects(draft: Draft<GameState>, sourceId: CardInstanceId): boolean {
  const ended = draft.effects.filter(
    (effect) => effect.duration === "whileSourceAttached" && effect.sourceId === sourceId,
  );
  if (ended.length === 0) return false;
  draft.effects = draft.effects.filter(
    (effect) => !(effect.duration === "whileSourceAttached" && effect.sourceId === sourceId),
  );
  restoreCopiedTraits(draft, ended as ContinuousEffect[]);
  return true;
}

/** Whether a `whileSourceAttached` effect still holds (source attached to target, or attached). */
export function attachedEffectAlive(state: GameState, effect: ContinuousEffect): boolean {
  if (effect.duration !== "whileSourceAttached") return true;
  const source = state.cards[effect.sourceId];
  if (!source || source.attachedTo === undefined) return false;
  if (isCardTarget(effect.target) && effect.target !== effect.sourceId) {
    return source.attachedTo === effect.target;
  }
  return true;
}
