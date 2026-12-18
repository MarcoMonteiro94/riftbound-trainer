/**
 * #683: identical units in a crowded battlefield row pile up instead of fanning: the first
 * card of a run shows whole and the others sit a few pixels behind it, under a "×N" counter.
 * Pure so the layout stays deterministic and testable; the CSS applies the step.
 */

import type { CardView } from "@/lib/sim/client";

/** Rows with fewer cards fan as before. */
export const UNIT_STACK_MIN_ROW = 4;

/**
 * What a unit shows on the table; two units with the same key look the same, so one can
 * stand for the other. Null for a card that never piles (hidden, facedown, with gear).
 */
export function unitStackKey(card: CardView): string | null {
  if (card.hidden || card.facedown || card.equipped?.length) return null;
  return JSON.stringify([
    card.name,
    card.imageUrl,
    card.controller,
    card.exhausted,
    card.stunned,
    card.damage,
    card.buffs,
    card.might?.effective ?? null,
    card.keywords,
    card.attachments ?? [],
    card.label,
  ]);
}

/** A pile shows the edges of this many cards behind its top one; the rest sit under them. */
export const UNIT_STACK_EDGES = 2;

export interface UnitStacks {
  /** The card sits behind the one before it, in the same pile. */
  readonly piled: readonly boolean[];
  /** A piled card past the first UNIT_STACK_EDGES of its pile: it adds no width. */
  readonly deep: readonly boolean[];
  /** On the last card of each pile: how many cards it holds; 0 elsewhere. */
  readonly count: readonly number[];
}

export function unitStacks(keys: readonly (string | null)[], enabled = true): UnitStacks {
  const on = enabled && keys.length >= UNIT_STACK_MIN_ROW;
  const piled = keys.map((key, i) => on && i > 0 && key !== null && key === keys[i - 1]);
  const count = keys.map(() => 0);
  const deep = keys.map(() => false);
  let run = 1;
  for (let i = 1; i <= keys.length; i += 1) {
    if (piled[i]) {
      run += 1;
      deep[i] = run - 1 > UNIT_STACK_EDGES;
    } else {
      if (run > 1) count[i - 1] = run;
      run = 1;
    }
  }
  return { piled, deep, count };
}

/**
 * #761: a Base with this many slots (a pile counts as one) no longer fits beside the runes and
 * the corner: it takes a full-width row of its own, and without piles its cards wrap instead of
 * overlapping, so every unit keeps a target of its own.
 */
export const BASE_WIDE_MIN_SLOTS = 4;

/** With piles, 3 groups already touch in the narrow column (#759 item 6), so 3 slots suffice. */
export const BASE_WIDE_MIN_PILED_SLOTS = 3;

export function baseIsWide(slots: number, piles = false): boolean {
  return slots >= (piles ? BASE_WIDE_MIN_PILED_SLOTS : BASE_WIDE_MIN_SLOTS);
}

/**
 * #755: a Base holds objects of every kind in the order they came; identical ones may sit
 * apart. Brings each group together, in the order its first card appeared, so they pile.
 * A card that never piles (key null) keeps its place.
 */
export function groupByKey<T>(items: readonly T[], keyOf: (item: T) => string | null): T[] {
  const groups = new Map<string, T[]>();
  const order: (T[] | T)[] = [];
  for (const item of items) {
    const key = keyOf(item);
    if (key === null) {
      order.push(item);
      continue;
    }
    const group = groups.get(key);
    if (group) group.push(item);
    else {
      const fresh = [item];
      groups.set(key, fresh);
      order.push(fresh);
    }
  }
  return order.flatMap((entry) => (Array.isArray(entry) ? entry : [entry]));
}
