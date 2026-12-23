"use client";

import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import styles from "./play.module.css";

const GAP = 6;
const MARGIN = 6;
const LIFT = 140;
const LIFT_STEP = 4;
/** A dock farther than this from the card (centre to centre, vertically) is not offered. */
const DOCK_REACH = 220;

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
 *
 * #643: `keep` are the rects the player reads to make the play (the runes that pay for
 * it): covering them costs the most, so a crowded phone covers the hand first. `docks`
 * are free slots near the card (the empty chain slot right of End Turn on a phone),
 * tried after the spots by the card and before the climb.
 */
export function placeBy(
  anchor: Rect,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  avoid: readonly Rect[] = [],
  cards: readonly Rect[] = [],
  extra: {
    readonly keep?: readonly Rect[];
    readonly docks?: readonly Rect[];
    /** What the box may never cover besides the selected card (the turn's main button). */
    readonly hard?: readonly Rect[];
  } = {},
): Placement {
  const keep = extra.keep ?? [];
  const hard = [anchor, ...(extra.hard ?? [])];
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
  const anchorMid = anchor.top + anchor.height / 2;
  for (const dock of extra.docks ?? []) {
    if (dock.width < size.width || dock.height === 0) continue;
    if (Math.abs(dock.top + dock.height / 2 - anchorMid) > DOCK_REACH) continue;
    const top = dock.top + (dock.height - size.height) / 2;
    const near = Math.max(dock.left, Math.min(centreX, dock.left + dock.width - size.width));
    for (const left of [near, dock.left, dock.left + dock.width - size.width]) {
      candidates.push({ side: "above", left, top });
    }
  }
  const above = anchor.top - GAP - size.height;
  for (let lift = LIFT_STEP; lift <= LIFT; lift += LIFT_STEP) {
    for (const left of [centreX, anchor.left, anchor.left + anchor.width - size.width]) {
      candidates.push({ side: "above", left, top: above - lift, lifted: true });
    }
  }
  const costOf = (box: Rect) =>
    avoid.reduce((sum, r) => sum + overlap(box, r) * 4, 0) +
    keep.reduce((sum, r) => sum + overlap(box, r) * 16, 0) +
    cards.reduce((sum, r) => sum + overlap(box, r) * 2, 0);
  const clearsHard = (box: Rect) => hard.every((r) => overlap(box, r) === 0);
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
    if (!clearsHard(box)) continue;
    const cost = costOf(box);
    if (cost === 0) return placement;
    if (best === null || cost < best.cost) best = { placement, cost };
  }
  if (best !== null) return best.placement;
  // #1308: no candidate by the card clears the hard rects (the selected card and
  // the turn's main button): scan the viewport for a spot that covers least and
  // still clears them, so the bar never leaves the screen nor covers the button.
  const lefts = [
    ...new Set(
      [
        MARGIN,
        viewport.width - MARGIN - size.width,
        anchor.left,
        anchor.left + anchor.width - size.width,
        centreX,
      ].map(clampX),
    ),
  ];
  for (let top = MARGIN; top <= viewport.height - MARGIN - size.height; top += LIFT_STEP) {
    for (const left of lefts) {
      const placement: Placement = { side: "above", left, top };
      const box = { ...placement, ...size };
      if (!clearsHard(box)) continue;
      const cost = costOf(box);
      if (best === null || cost < best.cost) best = { placement, cost };
    }
  }
  return (
    best?.placement ?? {
      side: "over",
      left: clampX(centreX),
      top: clampY(anchor.top + GAP),
    }
  );
}

/** #643: the viewer's runes and Rune Deck, read to pay for the play: the last thing to cover. */
const KEEP_CLEAR = '[data-area="you"] :is([data-rune-card], [data-pile="rune-deck"])';

/** What the button must not cover beyond the destinations: the viewer's other cards and
 * piles, and every other control on screen (the rails). #699: on a desktop the hand now
 * fills the strip under the Base row, so for a card outside the hand (a unit to move) the
 * hand is not an obstacle: the button may sit over the top of the fan, as it does on a
 * phone, instead of over the units it moves. */
export function obstacleElements(scope: HTMLElement | null, anchor: HTMLElement): HTMLElement[] {
  const anchorInHand = anchor.closest('[data-area="hand"]') !== null;
  const cards = scope
    ? [
        ...scope.querySelectorAll<HTMLElement>(
          '[data-area="you"] :is([data-card-id], details):not([data-rune-card])',
        ),
      ]
    : [];
  const controls = [
    ...document.querySelectorAll<HTMLElement>("button, a[href], summary, label, input"),
  ];
  const found = [...cards, ...controls].filter(
    (el) =>
      el !== anchor &&
      !el.matches('[data-testid="chain-action"][data-hotspot="true"]') &&
      !anchor.contains(el) &&
      !el.closest("[data-card-action]") &&
      (anchorInHand || el.closest('[data-area="hand"]') === null),
  );
  // A card and the button wrapping it share the same box: counting both would
  // double its cost and hide the footer controls behind it (#1308). Labels keep
  // their checkbox as its own obstacle.
  const obstacles = new Set(found);
  const isFormLabel = (el: HTMLElement) => el.matches("label, input");
  return found.filter((el) => {
    if (isFormLabel(el)) return true;
    for (let parent = el.parentElement; parent !== null; parent = parent.parentElement) {
      if (obstacles.has(parent) && !isFormLabel(parent)) return false;
    }
    return true;
  });
}

/**
 * The card the bar follows. In the Center layout (#1294) the band leaves little room
 * above the hand, so the selected card starts at the top of its own Auto pay chip and
 * label: the bar clears them as well as the main button. Classic keeps the card alone.
 */
export function anchorRect(anchor: HTMLElement): Rect {
  const card = anchor.getBoundingClientRect();
  const chip = anchor.closest('[data-main-button="center"]')
    ? anchor.closest("[data-selected]")?.querySelector('[data-testid="auto-pay"]')
    : null;
  // The chip and its "Auto pay" label above it. Hidden on touch and narrow screens: empty boxes.
  const parts = chip ? [chip, ...chip.querySelectorAll("*")] : [];
  const rise = parts.reduce((max, part) => {
    const box = part.getBoundingClientRect();
    return box.height > 0 ? Math.max(max, card.top - box.top) : max;
  }, 0);
  return {
    left: card.left,
    top: card.top - rise,
    width: card.width,
    height: card.height + rise,
  };
}

function obstacles(scope: HTMLElement | null, anchor: HTMLElement): Rect[] {
  return obstacleElements(scope, anchor).map((el) => el.getBoundingClientRect());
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
          anchorRect(anchor),
          { width: box.offsetWidth, height: box.offsetHeight },
          { width: document.documentElement.clientWidth, height: window.innerHeight },
          [...document.querySelectorAll("[data-action-avoid]")].map((el) =>
            el.getBoundingClientRect(),
          ),
          obstacles(scope.current, anchor),
          {
            keep: [...(scope.current?.querySelectorAll(KEEP_CLEAR) ?? [])].map((el) =>
              el.getBoundingClientRect(),
            ),
            docks: [...(scope.current?.querySelectorAll("[data-chain-slot]") ?? [])].map((el) =>
              el.getBoundingClientRect(),
            ),
            // #1295: Click the table's hotspot is the whole battlefield area; count
            // the visible warning as the hard obstacle instead, not the area.
            hard: [
              ...document.querySelectorAll("[data-action-hard]"),
              ...document.querySelectorAll(
                '[data-testid="chain-action"]:not([data-hotspot="true"])',
              ),
            ].map((el) => el.getBoundingClientRect()),
          },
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
