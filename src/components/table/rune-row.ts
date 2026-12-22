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
 *
 * #683: with `stack`, a row that would overlap first piles each run of exhausted runes with a
 * short fixed step (a count on the top card says how many), so the ready runes keep their
 * room; only if the row still does not fit do the other steps shrink to a shared step.
 */

/** The step between two exhausted runes piled together (#683), in px. */
export const RUNE_STACK_STEP = 10;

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
  /** Pile the exhausted runes of a full row (#683); off while the runes are being chosen. */
  readonly stack?: boolean;
  /**
   * #1336: smallest shared overlap step the row should keep when it does not fit;
   * the layout may then be wider than `available` (the caller scrolls it).
   */
  readonly minStep?: number;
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
  /** Whether each rune is piled under the next one (both exhausted, #683). */
  readonly stackedWith: readonly boolean[];
  /** On the top card of a pile, how many runes the pile holds; 0 elsewhere. */
  readonly stackCount: readonly number[];
}

export function runeRowLayout(input: RuneRowInput): RuneRowLayout {
  const { cardWidth, cardHeight, gap, exhausted } = input;
  const widths = exhausted.map((turned) => (turned ? cardHeight : cardWidth));
  if (widths.length === 0) {
    return {
      offsets: [],
      widths: [],
      visible: [],
      step: null,
      width: 0,
      stackedWith: [],
      stackCount: [],
    };
  }
  const available = Math.max(0, input.available);
  const natural = widths.slice(0, -1).map((width) => width + gap);
  let piled = exhausted.map(() => false);
  if (input.stack && place(widths, natural, null).width > available) {
    piled = exhausted.map((turned, index) => turned && exhausted[index + 1] === true);
  }
  const fits = (step: number | null) => place(widths, natural, step, piled).width <= available;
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
    step = Math.max(low, input.minStep ?? 0);
  }
  return place(widths, natural, step, piled);
}

/** Offsets for a shared step (null: the natural steps), and the row's full extent. */
function place(
  widths: readonly number[],
  natural: readonly number[],
  step: number | null,
  piled: readonly boolean[] = widths.map(() => false),
): RuneRowLayout {
  const steps = natural.map((length, index) =>
    // A pile that still overflows shrinks with the rest of the row, never past its edge.
    piled[index]
      ? Math.min(RUNE_STACK_STEP, step ?? RUNE_STACK_STEP)
      : step === null
        ? length
        : Math.min(length, step),
  );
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
  const stackCount = piled.map((_, index) => {
    if (index === 0 || !piled[index - 1] || piled[index]) return 0;
    let first = index - 1;
    while (first > 0 && piled[first - 1]) first -= 1;
    return index - first + 1;
  });
  return { offsets, widths, visible, step, width, stackedWith: [...piled], stackCount };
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
