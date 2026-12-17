/**
 * Where a first-match coach mark goes (#535). Pure geometry: the viewport, the
 * zone the tip talks about, the tip's size and the boxes it must never cover
 * (every live control on screen) come in; the tip's top-left corner comes out,
 * or null when no free spot exists and the tip has to wait.
 */

/**
 * Cards on the table, for coach marks to stay off and route their lines
 * around. A battlefield is a card too, but its lane is mostly empty table:
 * it is a zone, not a card to keep clear.
 */
export const CARD_SELECTOR =
  ':is([data-card-id], [data-hidden="true"]):not([data-area="battlefield"])';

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
  /**
   * #628: a further test a free spot must pass (the line to the anchor has a
   * clear route). Asked in order of preference, so the nearest accepted spot wins.
   */
  readonly accept?: (point: Point) => boolean;
}

/** Free spots checked against `accept` before the tip gives up and waits. */
const MAX_ACCEPT_CHECKS = 400;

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
  const accept = input.accept ?? (() => true);
  if (input.current && free(input.current.x, input.current.y) && accept(input.current)) {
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

  const spots: { point: Point; score: number }[] = [];
  for (const x of xs) {
    for (const y of ys) {
      if (!free(x, y)) continue;
      const box = { left: x, top: y, width: size.width, height: size.height };
      // Nearest to the anchor; centred on it breaks ties.
      const offset = Math.hypot(
        x + size.width / 2 - (anchor.left + anchor.width / 2),
        y + size.height / 2 - (anchor.top + anchor.height / 2),
      );
      spots.push({ point: { x, y }, score: distance(box, anchor) * 4 + offset });
    }
  }
  spots.sort((a, b) => a.score - b.score);
  const checks = input.accept === undefined ? spots.length : MAX_ACCEPT_CHECKS;
  for (const spot of spots.slice(0, checks)) {
    if (accept(spot.point)) return spot.point;
  }
  return null;
}

export interface TipPlacementInput extends Omit<PlacementInput, "accept"> {
  /** What the line to the anchor must not run across: cards and battlefields. */
  readonly lineObstacles: readonly Box[];
  /** The line stays inside these bounds (the viewport). */
  readonly bounds?: Size;
}

/**
 * #628: the free spot nearest the anchor whose line to it has a clear route,
 * with that line; null when none has, and the tip waits as a chip.
 */
export function placeTip(
  input: TipPlacementInput,
): { readonly at: Point; readonly line: readonly Point[] } | null {
  const { anchor, size, lineObstacles, bounds } = input;
  const lineFor = (point: Point) =>
    clearRoute({ left: point.x, top: point.y, ...size }, anchor, lineObstacles, 8, bounds);
  const at = placeCoachMark({ ...input, accept: (point) => lineFor(point) !== null });
  if (at === null) return null;
  return { at, line: lineFor(at)! };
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

/**
 * True when the segment a-b passes through the inside of the box; running
 * along an edge does not count. Liang-Barsky clipping, so it is cheap enough
 * to test every spot a tip might take (#628).
 */
function crosses(a: Point, b: Point, box: Box): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  const edges: readonly (readonly [number, number])[] = [
    [-dx, a.x - box.left],
    [dx, right(box) - a.x],
    [-dy, a.y - box.top],
    [dy, bottom(box) - a.y],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q <= 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 >= t1) return false;
  }
  return (t1 - t0) * Math.hypot(dx, dy) > 0.5;
}

function length(path: readonly Point[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i += 1) {
    total += Math.hypot(path[i]!.x - path[i - 1]!.x, path[i]!.y - path[i - 1]!.y);
  }
  return total;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * The line from the tip to its anchor (#577), as a polyline that never runs
 * across a card. The straight connector when it is clear; otherwise an elbow
 * along the free gutter just outside one side of the anchor, the shortest
 * clear one, kept inside bounds when given. With no clear route it falls back to the
 * straight line.
 */
export function route(
  tip: Box,
  anchor: Box,
  obstacles: readonly Box[],
  offset = 8,
  bounds?: { readonly width: number; readonly height: number },
): readonly Point[] {
  const straight = connector(tip, anchor);
  return clearRoute(tip, anchor, obstacles, offset, bounds) ?? [straight.from, straight.to];
}

/** The shortest clear route of `route`, or null when every one is blocked (#628). */
export function clearRoute(
  tip: Box,
  anchor: Box,
  obstacles: readonly Box[],
  offset = 8,
  bounds?: { readonly width: number; readonly height: number },
): readonly Point[] | null {
  const straight = connector(tip, anchor);
  const clear = (path: readonly Point[]) =>
    path.every(
      (point, i) => i === 0 || obstacles.every((box) => !crosses(path[i - 1]!, point, box)),
    );
  const direct = [straight.from, straight.to];
  if (clear(direct)) return direct;

  const candidates: Point[][] = [];
  const ax = anchor.left + anchor.width / 2;
  const ay = anchor.top + anchor.height / 2;
  // Horizontal gutters above and below the anchor.
  for (const [g, edge] of [
    [anchor.top - offset, anchor.top],
    [bottom(anchor) + offset, bottom(anchor)],
  ] as const) {
    const facing = tip.left + tip.width / 2 < ax ? right(tip) : tip.left;
    if (g >= tip.top && g <= bottom(tip)) {
      candidates.push([
        { x: facing, y: g },
        { x: ax, y: g },
        { x: ax, y: edge },
      ]);
    } else {
      const sx = clamp(ax, tip.left + 12, right(tip) - 12);
      const sy = g < tip.top ? tip.top : bottom(tip);
      candidates.push([
        { x: sx, y: sy },
        { x: sx, y: g },
        { x: ax, y: g },
        { x: ax, y: edge },
      ]);
    }
  }
  // Vertical gutters left and right of the anchor.
  for (const [g, edge] of [
    [anchor.left - offset, anchor.left],
    [right(anchor) + offset, right(anchor)],
  ] as const) {
    const facing = tip.top + tip.height / 2 < ay ? bottom(tip) : tip.top;
    if (g >= tip.left && g <= right(tip)) {
      candidates.push([
        { x: g, y: facing },
        { x: g, y: ay },
        { x: edge, y: ay },
      ]);
    } else {
      const sy = clamp(ay, tip.top + 12, bottom(tip) - 12);
      const sx = g < tip.left ? tip.left : right(tip);
      candidates.push([
        { x: sx, y: sy },
        { x: g, y: sy },
        { x: g, y: ay },
        { x: edge, y: ay },
      ]);
    }
  }
  let best: readonly Point[] | null = null;
  const inside = (path: readonly Point[]) =>
    bounds === undefined ||
    path.every((p) => p.x >= 0 && p.y >= 0 && p.x <= bounds.width && p.y <= bounds.height);
  for (const path of candidates) {
    if (!inside(path) || !clear(path)) continue;
    if (best === null || length(path) < length(best)) best = path;
  }
  return best;
}
