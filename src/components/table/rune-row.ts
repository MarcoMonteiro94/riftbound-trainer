/**
 * Geometry of a rune row (#539): pure, so it is unit-tested without a DOM.
 *
 * A ready rune takes a card's width; an exhausted one is the same card turned 90° in
 * place, so it takes the card's height. When the row has room, runes sit side by side
 * with a gap. When it does not, the row overlaps with one regular step (the RiftAtlas
 * row, spec §4 and §11.19): every step that would be longer than that step shrinks to
 * it, the shorter ones keep their natural length, and the last rune shows whole. The row
 * never wraps and no box reaches past `available` (unless one card alone is wider), so it
 * stays inside its zone.
 */

export interface RuneRowInput {
  /** Width the row may use, in px. */
  readonly available: number;
  /** Width and height of an upright card, in px. */
  readonly cardWidth: number;
  readonly cardHeight: number;
  /** Gap between runes while nothing overlaps, in px. */
  readonly gap: number;
  /** One entry per rune, in row order. */
  readonly exhausted: readonly boolean[];
}

export interface RuneRowLayout {
  /** Offset of each rune's box from the row's start edge, in px. */
  readonly offsets: readonly number[];
  /** Width of each rune's box: the card's width, or its height when exhausted. */
  readonly widths: readonly number[];
  /** Width of the visible strip of each rune, the last one whole. */
  readonly visible: readonly number[];
  /** The shared step of the overlapping runes, or null when nothing overlaps. */
  readonly step: number | null;
  /** Extent of the row (the furthest box edge), never above `available` while a card fits. */
  readonly width: number;
}

export function runeRowLayout(input: RuneRowInput): RuneRowLayout {
  const { cardWidth, cardHeight, gap, exhausted } = input;
  const widths = exhausted.map((turned) => (turned ? cardHeight : cardWidth));
  if (widths.length === 0) return { offsets: [], widths: [], visible: [], step: null, width: 0 };
  const natural = widths.slice(0, -1).map((width) => width + gap);
  const available = Math.max(0, input.available);
  const fits = (step: number | null) => place(widths, natural, step).width <= available;
  let step: number | null = null;
  if (!fits(null)) {
    // The extent only grows with the step: the longest step that keeps every box inside.
    let low = 0;
    let high = Math.max(...natural);
    for (let round = 0; round < 32; round++) {
      const middle = (low + high) / 2;
      if (fits(middle)) low = middle;
      else high = middle;
    }
    step = low;
  }
  return place(widths, natural, step);
}

/** Offsets for a shared step (null: the natural steps), and the row's full extent. */
function place(
  widths: readonly number[],
  natural: readonly number[],
  step: number | null,
): RuneRowLayout {
  const steps = natural.map((length) => (step === null ? length : Math.min(length, step)));
  const offsets: number[] = [];
  let at = 0;
  let width = 0;
  widths.forEach((box, index) => {
    offsets.push(at);
    width = Math.max(width, at + box);
    if (index < steps.length) at += steps[index]!;
  });
  const visible = widths.map((box, index) =>
    index < steps.length ? Math.min(box, steps[index]!) : box,
  );
  return { offsets, widths, visible, step, width };
}

/** A box's extent on the row's axis, in px (screen coordinates). */
export interface Span {
  readonly start: number;
  readonly end: number;
}

/**
 * How far the row may grow past its own edge over the Base beside it (#640): up to the Base's
 * far edge, on whichever side the Base sits; 0 with no Base, or one that overlaps the row.
 */
export function runeReach(row: Span, base: Span | null): number {
  if (!base) return 0;
  if (base.start >= row.end) return base.end - row.end;
  if (base.end <= row.start) return row.start - base.start;
  return 0;
}

/** The shortest overlap step a spread row aims for (#642): a strip a pointer still hits. */
export const RUNE_SPREAD_STEP = 44;

/**
 * How much of `reach` a spread row takes over the Base (#642): none when its own width already
 * gives every overlap step `minStep` or more, else just enough for that step, at most `reach`.
 * The rest of the Base stays visible and clickable.
 */
export function runeSpreadReach(
  own: number,
  reach: number,
  cards: Omit<RuneRowInput, "available">,
  minStep: number = RUNE_SPREAD_STEP,
): number {
  if (!(reach > 0)) return 0;
  const { step } = runeRowLayout({ ...cards, available: own });
  if (step === null || step >= minStep) return 0;
  const widths = cards.exhausted.map((turned) => (turned ? cards.cardHeight : cards.cardWidth));
  const natural = widths.slice(0, -1).map((width) => width + cards.gap);
  const needed = place(widths, natural, minStep).width;
  return Math.min(reach, Math.max(0, Math.ceil(needed - own)));
}
