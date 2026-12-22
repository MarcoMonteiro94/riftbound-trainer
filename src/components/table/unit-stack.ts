/**
 * #683: identical units in a crowded battlefield row pile up instead of fanning: the first
 * card of a run shows whole and the others sit a few pixels behind it, under a "×N" counter.
 * Pure so the layout stays deterministic and testable; the CSS applies the step.
 */

import type { CardView } from "@/lib/sim/client";

/** Rows with fewer cards fan as before. */
export const UNIT_STACK_MIN_ROW = 4;

// #977: the Base never piles. Its duplicate units stay separate, side by side or wrapped,
// so every copy keeps its own name/art and target while the wide row has room.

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
 * #761/#977: a Base with this many cards no longer fits beside the runes and the corner: it
 * takes a full-width row of its own, where its cards shrink and wrap instead of overlapping,
 * so every copy stays visible and keeps a target of its own.
 */
export const BASE_WIDE_MIN_SLOTS = 4;

export function baseIsWide(slots: number): boolean {
  return slots >= BASE_WIDE_MIN_SLOTS;
}

/**
 * #1250: a Base with fewer than 4 cards still takes the wide row when its fan would
 * have to overlap much more than it fits (e.g. 3 cards + 3 piles narrow the Base
 * column to ~137px for ~313px of cards). A normal 3-card fan still overlaps a little
 * by design; only when the column is far too narrow (the cards need 1.5x its width)
 * the row switches to the wide layout so every Move/View button stays reachable.
 */
export function baseFanNeedsWide(required: number, available: number): boolean {
  return available > 0 && required > available * 1.5;
}
