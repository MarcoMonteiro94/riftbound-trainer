/**
 * Where a first-match coach mark goes (#535). Pure geometry: the viewport, the
 * zone the tip talks about, the tip's size and the boxes it must never cover
 * (every live control on screen) come in; the tip's top-left corner comes out,
 * or null when no free spot exists and the tip has to wait.
 */

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface PlacementInput {
  readonly viewport: Size;
  /** The zone the tip points at; it stays uncovered too. */
  readonly anchor: Box;
  readonly size: Size;
  /** Controls the tip must not overlap. */
  readonly obstacles: readonly Box[];
  /** Space kept between the tip and the anchor or a control. */
  readonly gap: number;
  /** Space kept to the viewport edges. */
  readonly margin: number;
  /** A spot already in use: kept while it is still free, so the tip does not jump. */
  readonly current?: Point | null;
}

const right = (box: Box) => box.left + box.width;
const bottom = (box: Box) => box.top + box.height;

export function overlaps(a: Box, b: Box): boolean {
  return a.left < right(b) && b.left < right(a) && a.top < bottom(b) && b.top < bottom(a);
}

function inflate(box: Box, by: number): Box {
  return {
    left: box.left - by,
    top: box.top - by,
    width: box.width + 2 * by,
    height: box.height + 2 * by,
  };
}

/** Gap between two boxes (0 when they touch or overlap). */
export function distance(a: Box, b: Box): number {
  const dx = Math.max(0, b.left - right(a), a.left - right(b));
  const dy = Math.max(0, b.top - bottom(a), a.top - bottom(b));
  return Math.hypot(dx, dy);
}

/**
 * The free spot nearest the anchor. Candidates are the spots flush against
 * each side of the anchor and of every control (where free space starts),
 * plus a coarse grid over the viewport; the nearest free one wins.
 */
export function placeCoachMark(input: PlacementInput): Point | null {
  const { viewport, anchor, size, gap, margin } = input;
  const maxLeft = viewport.width - margin - size.width;
  const maxTop = viewport.height - margin - size.height;
  if (maxLeft < margin || maxTop < margin) return null;
  const blocked = [anchor, ...input.obstacles].map((box) => inflate(box, gap));
  const free = (left: number, top: number) => {
    if (left < margin || top < margin) return false;
    if (left > maxLeft || top > maxTop) return false;
    const box = { left, top, width: size.width, height: size.height };
    return blocked.every((other) => !overlaps(box, other));
  };
  if (input.current && free(input.current.x, input.current.y)) {
    return input.current;
  }

  const xs = new Set<number>();
  const ys = new Set<number>();
  const clampX = (x: number) => Math.round(Math.min(maxLeft, Math.max(margin, x)));
  const clampY = (y: number) => Math.round(Math.min(maxTop, Math.max(margin, y)));
  for (const box of blocked) {
    xs.add(clampX(right(box)));
    xs.add(clampX(box.left - size.width));
    ys.add(clampY(bottom(box)));
    ys.add(clampY(box.top - size.height));
  }
  xs.add(clampX(anchor.left + anchor.width / 2 - size.width / 2));
  ys.add(clampY(anchor.top + anchor.height / 2 - size.height / 2));
  const step = Math.max(8, Math.round(Math.min(viewport.width, viewport.height) / 40));
  for (let x = margin; x <= maxLeft; x += step) xs.add(Math.round(x));
  for (let y = margin; y <= maxTop; y += step) ys.add(Math.round(y));
  xs.add(Math.round(maxLeft));
  ys.add(Math.round(maxTop));

  let best: { point: Point; score: number } | null = null;
  for (const x of xs) {
    for (const y of ys) {
      if (!free(x, y)) continue;
      const box = { left: x, top: y, width: size.width, height: size.height };
      // Nearest to the anchor; centred on it breaks ties.
      const offset = Math.hypot(
        x + size.width / 2 - (anchor.left + anchor.width / 2),
        y + size.height / 2 - (anchor.top + anchor.height / 2),
      );
      const score = distance(box, anchor) * 4 + offset;
      if (best === null || score < best.score) best = { point: { x, y }, score };
    }
  }
  return best?.point ?? null;
}

/** The ends of the line from the tip to the anchor: the nearest points of the two boxes. */
export function connector(tip: Box, anchor: Box): { from: Point; to: Point } {
  const axis = (aStart: number, aSize: number, bStart: number, bSize: number) => {
    const aEnd = aStart + aSize;
    const bEnd = bStart + bSize;
    if (aEnd < bStart) return [aEnd, bStart] as const;
    if (bEnd < aStart) return [aStart, bEnd] as const;
    const mid = (Math.max(aStart, bStart) + Math.min(aEnd, bEnd)) / 2;
    return [mid, mid] as const;
  };
  const [fx, tx] = axis(tip.left, tip.width, anchor.left, anchor.width);
  const [fy, ty] = axis(tip.top, tip.height, anchor.top, anchor.height);
  return { from: { x: fx, y: fy }, to: { x: tx, y: ty } };
}
