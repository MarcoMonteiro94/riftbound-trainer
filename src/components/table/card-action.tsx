"use client";

import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import styles from "./play.module.css";

const GAP = 6;
const MARGIN = 6;
const LIFT = 140;
const LIFT_STEP = 4;

type Side = "above" | "below" | "left" | "right" | "over";

interface Rect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

interface Placement {
  readonly left: number;
  readonly top: number;
  readonly side: Side;
}

function overlap(a: Rect, b: Rect): number {
  const w = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
  const h = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Where a box of `size` sits by `anchor`, inside the viewport: above it, centred, then
 * below, beside it, and over its top part last. The first spot that clears the anchor,
 * every `avoid` rect (the table's own "Play here"/"Move here") and every `cards` rect
 * (the viewer's board cards and the other controls) wins. When none does, the box climbs
 * above the anchor to the nearest clear spot, at most LIFT px up; failing that, the spot
 * that covers least.
 */
export function placeBy(
  anchor: Rect,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  avoid: readonly Rect[] = [],
  cards: readonly Rect[] = [],
): Placement {
  const clampX = (x: number) => Math.max(MARGIN, Math.min(x, viewport.width - MARGIN - size.width));
  const clampY = (y: number) =>
    Math.max(MARGIN, Math.min(y, viewport.height - MARGIN - size.height));
  const centreX = anchor.left + anchor.width / 2 - size.width / 2;
  const centreY = anchor.top + anchor.height / 2 - size.height / 2;
  const candidates: { side: Side; left: number; top: number; lifted?: boolean }[] = [
    { side: "above", left: centreX, top: anchor.top - GAP - size.height },
    { side: "below", left: centreX, top: anchor.top + anchor.height + GAP },
    { side: "right", left: anchor.left + anchor.width + GAP, top: centreY },
    { side: "left", left: anchor.left - GAP - size.width, top: centreY },
    { side: "above", left: anchor.left, top: anchor.top - GAP - size.height },
    {
      side: "above",
      left: anchor.left + anchor.width - size.width,
      top: anchor.top - GAP - size.height,
    },
  ];
  const above = anchor.top - GAP - size.height;
  for (let lift = LIFT_STEP; lift <= LIFT; lift += LIFT_STEP) {
    for (const left of [centreX, anchor.left, anchor.left + anchor.width - size.width]) {
      candidates.push({ side: "above", left, top: above - lift, lifted: true });
    }
  }
  let best: { placement: Placement; cost: number } | null = null;
  for (const c of candidates) {
    const fits =
      c.top >= MARGIN &&
      c.top + size.height <= viewport.height - MARGIN &&
      c.left >= MARGIN - size.width / 2 &&
      c.left <= viewport.width - MARGIN - size.width / 2;
    if (!fits) continue;
    const placement = { side: c.side, left: clampX(c.left), top: clampY(c.top) };
    const box = { ...placement, ...size };
    const cost =
      overlap(box, anchor) +
      avoid.reduce((sum, r) => sum + overlap(box, r) * 4, 0) +
      cards.reduce((sum, r) => sum + overlap(box, r) * 2, 0);
    if (cost === 0) return placement;
    if (!c.lifted && (best === null || cost < best.cost)) best = { placement, cost };
  }
  return (
    best?.placement ?? {
      side: "over",
      left: clampX(centreX),
      top: clampY(anchor.top + GAP),
    }
  );
}

/** What the button must not cover beyond the destinations: the viewer's other cards and
 * piles, and every other control on screen (the rails). */
function obstacles(scope: HTMLElement | null, anchor: HTMLElement): Rect[] {
  const cards = scope
    ? [...scope.querySelectorAll<HTMLElement>('[data-area="you"] :is([data-card-id], details)')]
    : [];
  const controls = [...document.querySelectorAll<HTMLElement>("button, a[href], summary")];
  return [...cards, ...controls]
    .filter((el) => el !== anchor && !anchor.contains(el) && !el.closest("[data-card-action]"))
    .map((el) => el.getBoundingClientRect());
}

/**
 * The play/move action as one compact button by the card it acts on (#536): it follows
 * the card (the selected hand card rises, the hand fan reflows) and stays in the viewport.
 */
export function CardAction({
  anchorId,
  scope,
  children,
  label,
  testId,
}: {
  /** `data-card-id` of the card the button belongs to. */
  anchorId: string;
  /** The table the card is in. */
  scope: RefObject<HTMLElement | null>;
  children: ReactNode;
  label: string;
  testId: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState<Placement | null>(null);
  useLayoutEffect(() => {
    let frame = 0;
    let last = "";
    const measure = () => {
      const box = ref.current;
      const anchor = scope.current?.querySelector<HTMLElement>(
        `[data-card-id="${CSS.escape(anchorId)}"]`,
      );
      if (box && anchor) {
        const next = placeBy(
          anchor.getBoundingClientRect(),
          { width: box.offsetWidth, height: box.offsetHeight },
          { width: document.documentElement.clientWidth, height: window.innerHeight },
          [...document.querySelectorAll("[data-action-avoid]")].map((el) =>
            el.getBoundingClientRect(),
          ),
          obstacles(scope.current, anchor),
        );
        const key = `${Math.round(next.left)} ${Math.round(next.top)} ${next.side}`;
        if (key !== last) {
          last = key;
          setPlacement(next);
        }
      }
      if (typeof requestAnimationFrame === "function") frame = requestAnimationFrame(measure);
    };
    measure();
    return () => {
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame);
    };
  }, [anchorId, scope]);
  return (
    <div
      ref={ref}
      className={styles.cardAction}
      role="region"
      aria-label={label}
      data-testid={testId}
      data-card-action
      data-preview-avoid
      data-side={placement?.side}
      data-placed={placement === null ? undefined : "true"}
      style={placement === null ? undefined : { left: placement.left, top: placement.top }}
    >
      {children}
    </div>
  );
}
