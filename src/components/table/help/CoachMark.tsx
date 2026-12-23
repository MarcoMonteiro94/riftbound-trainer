"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  CARD_SELECTOR,
  clearRoute,
  placeCoachMark,
  placeTip,
  type Box,
  type Point,
  type Size,
} from "./coach-placement";
import styles from "./help.module.css";

export interface CoachMarkProps {
  /** What the mark is: test ids and labels follow it. */
  readonly kind: "tip" | "tutorial";
  /** Identifies the mark's content; mount with `key={id}` so a new one starts in its own spot. */
  readonly id: string;
  /** The zone the mark talks about, most specific first; the first one on screen wins. */
  readonly anchors: readonly string[];
  readonly eyebrow: string;
  readonly title: string;
  readonly body: string;
  /** The card's buttons; `focusable` is false while the card is not shown. */
  readonly actions: (focusable: boolean) => ReactNode;
  /** Start opened when it has to wait as a chip (the tutorial's completion card). */
  readonly defaultOpen?: boolean;
}

const LABELS = {
  tip: { card: "onboarding-tip", chip: "onboarding-tip-chip", noun: "tip" },
  tutorial: { card: "tutorial-step", chip: "tutorial-step-chip", noun: "step" },
} as const;

/**
 * What a tip must never cover: every live control (buttons, links, fields,
 * the hand), the surfaces that hold a decision or a prompt, whose text the
 * player reads before acting, and the score.
 */
export const KEEP_CLEAR = [
  "button",
  "a[href]",
  "input",
  "select",
  "textarea",
  "summary",
  '[role="button"]',
  '[role="dialog"]',
  '[tabindex]:not([tabindex="-1"])',
  '[data-area="hand"]',
  '[data-testid="match-header"]',
  '[data-testid="decision"]',
  '[data-testid="battlefield-prompt"]',
  '[data-testid="target-toast"]',
  '[data-testid="chain-dock"]',
  '[data-testid="main-action-band"]',
  '[data-testid="game-result"]',
  '[data-testid="match-toasts"] > *',
  '[id$="-title"]',
  '[data-testid="mulligan"] :is(p, ul)',
  '[data-testid="ready-to-start"] p',
  // #594: who starts reads whole; the tip never covers a panel's title.
  '[data-testid="starter-label"]',
  // The score and who is playing stay readable.
  '[data-testid^="score-track-"]',
  '[data-testid^="player-plate-"]',
  // #628: the End Turn column (Switch seat, End Turn, the phase) stays whole.
  '[data-area="turn-actions"]',
  '[data-testid="phase-label"]',
  // #642: the side panel's text reads whole (the bot's last action, Skip
  // animation, the log), and so does every control's label.
  '[data-testid="bot-status"]',
  "label",
  '[data-area="panel"] :is(h2, h3, h4, p, li, dt, dd)',
].join(",");

/** #628: the line to the zone never runs across a battlefield, as it never crosses a card. */
const BATTLEFIELD_SELECTOR = '[data-area="battlefield"]';
/** #642: the line never runs across the side panel's decision or its text either. */
const PANEL_TEXT_SELECTOR =
  '[data-area="panel"] :is([data-testid="decision"], h2, h3, h4, p, li, dt, dd)';
/** #685: the desktop side column, kept whole by the tip. */
const SIDE_PANEL_SELECTOR = '[data-area="panel"]';
/** Room the line keeps from a battlefield's edge, so it never runs along one either. */
const LINE_CLEARANCE = 6;

/**
 * Board zones (#577): a tip never sits on a battlefield, the runes, a base,
 * a legend, the piles or any card. It goes to the free space around them,
 * with a line to its zone.
 */
const ZONES = [
  '[data-testid="table"] section[aria-label]:not([data-area="you"], [data-area="opponent"], [data-area="battlefields"])',
  '[data-area="battlefield"]',
].join(",");

const GAP = 12;
/** Time measured after each change, in ms (#1295). */
export const SETTLE_MS = 600;

export interface SettleLoop {
  schedule(): void;
  cancel(): void;
}

/**
 * Measures now and once per frame for SETTLE_MS of wall time (#1295): a slow CPU
 * takes fewer frames in the same time, and the last measure lands on or after
 * the deadline before the next frame is not requested.
 */
export function createSettleLoop(
  measure: () => void,
  requestFrame: (callback: () => void) => number,
  cancelFrame: (handle: number) => void,
  now: () => number = () => performance.now(),
): SettleLoop {
  let frame = 0;
  let until = 0;
  const tick = () => {
    frame = 0;
    measure();
    if (now() < until) frame = requestFrame(tick);
  };
  return {
    schedule() {
      until = now() + SETTLE_MS;
      if (frame === 0) frame = requestFrame(tick);
    },
    cancel() {
      if (frame !== 0) cancelFrame(frame);
      frame = 0;
    },
  };
}

type Layout =
  | { readonly mode: "measuring" }
  /** The tip sits in free space next to its zone. */
  | {
      readonly mode: "placed";
      readonly at: Point;
      readonly anchor: Box | null;
      readonly size: Size;
      /** Cards and battlefields on the table: the line goes around them. */
      readonly cards: readonly Box[];
    }
  /**
   * No free spot for the whole tip: a small chip waits at `at`; opened on
   * request, the tip shows at `openAt` over a scrim.
   */
  | {
      readonly mode: "waiting";
      readonly at: Point;
      readonly anchor: Box | null;
      readonly size: Size;
      readonly cards: readonly Box[];
      readonly chipSize: Size;
      readonly openAt: Point;
    }
  /** A modal holds the table, or not even the chip fits: nothing shows until the board frees up. */
  | { readonly mode: "hidden" };

const toBox = (rect: DOMRect): Box => ({
  left: Math.round(rect.left),
  top: Math.round(rect.top),
  width: Math.round(rect.width),
  height: Math.round(rect.height),
});

function shown(element: Element): boolean {
  if (element.closest('[inert], [aria-hidden="true"], [hidden]')) return false;
  const rect = element.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return false;
  if (rect.bottom <= 0 || rect.right <= 0) return false;
  if (rect.top >= window.innerHeight || rect.left >= window.innerWidth) return false;
  const style = window.getComputedStyle(element);
  return style.visibility !== "hidden" && style.opacity !== "0";
}

function findAnchor(anchors: readonly string[]): Box | null {
  for (const selector of anchors) {
    for (const element of document.querySelectorAll(selector)) {
      if (shown(element)) return toBox(element.getBoundingClientRect());
    }
  }
  return null;
}

function obstacles(root: Element, selector: string): Box[] {
  const boxes: Box[] = [];
  for (const element of document.querySelectorAll(selector)) {
    if (root.contains(element) || !shown(element)) continue;
    boxes.push(toBox(element.getBoundingClientRect()));
  }
  return boxes;
}

const contains = (outer: Box, inner: Box) =>
  inner.left >= outer.left &&
  inner.top >= outer.top &&
  inner.left + inner.width <= outer.left + outer.width &&
  inner.top + inner.height <= outer.top + outer.height;

const samePoint = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
const sameBox = (a: Box | null, b: Box | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.left === b.left &&
    a.top === b.top &&
    a.width === b.width &&
    a.height === b.height);
const boxesKey = (boxes: readonly Box[]) =>
  boxes.map((box) => `${box.left},${box.top},${box.width},${box.height}`).join(";");
function sameLayout(a: Layout, b: Layout): boolean {
  if (a.mode !== b.mode) return false;
  if (a.mode === "placed" || a.mode === "waiting") {
    const other = b as typeof a;
    return (
      samePoint(a.at, other.at) &&
      sameBox(a.anchor, other.anchor) &&
      a.size.width === other.size.width &&
      a.size.height === other.size.height &&
      boxesKey(a.cards) === boxesKey(other.cards) &&
      (a.mode !== "waiting" ||
        (samePoint(a.openAt, (other as typeof a).openAt) &&
          a.chipSize.width === (other as typeof a).chipSize.width &&
          a.chipSize.height === (other as typeof a).chipSize.height))
    );
  }
  return true;
}

/**
 * A coach mark (#535): a card in free space next to the zone it explains, with
 * a line to that zone, that never covers a control. When a decision or the
 * board leaves no room, it shrinks to a chip that opens the card on request.
 * The first-match tips (#268) and the guided tutorial's steps (#688) use it.
 */
export function CoachMark({
  kind,
  id,
  anchors,
  eyebrow,
  title,
  body,
  actions,
  defaultOpen = false,
}: CoachMarkProps) {
  const labels = LABELS[kind];
  const anchorsKey = anchors.join("\n");
  const rootRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const chipRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [layout, setLayout] = useState<Layout>({ mode: "measuring" });
  const [open, setOpen] = useState(defaultOpen);
  const layoutRef = useRef(layout);
  useLayoutEffect(() => {
    layoutRef.current = layout;
  });

  const place = useCallback(() => {
    const root = rootRef.current;
    const card = cardRef.current;
    const chip = chipRef.current;
    if (root === null || card === null || chip === null) return;
    // A modal (a pending decision dialog) makes the table inert: the tip waits unseen.
    if (
      root.closest("[inert]") !== null ||
      document.querySelector('[data-testid="decision"][data-modal="true"]') !== null
    ) {
      if (layoutRef.current.mode !== "hidden") setLayout({ mode: "hidden" });
      return;
    }
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const anchor = findAnchor(anchorsKey === "" ? [] : anchorsKey.split("\n"));
    // Without its zone on screen the tip still has to stay clear of controls.
    const target = anchor ?? {
      left: viewport.width / 2,
      top: viewport.height / 2,
      width: 0,
      height: 0,
    };
    const controls = obstacles(root, KEEP_CLEAR);
    const zones = obstacles(root, ZONES);
    const cardBoxes = obstacles(root, CARD_SELECTOR);
    // #685: on desktop the side panel (bot status, chain, decision and the turn log)
    // is a column of its own: the tip stays on the board and never covers it.
    const sidePanel = obstacles(root, SIDE_PANEL_SELECTOR).filter(
      (box) => box.left >= viewport.width / 2,
    );
    const blocked = [...controls, ...zones, ...cardBoxes, ...sidePanel];
    // The line may end on its own zone, so a battlefield that holds the anchor is not in the way.
    const cards = [
      ...cardBoxes,
      ...sidePanel,
      ...obstacles(root, BATTLEFIELD_SELECTOR)
        .filter((box) => anchor === null || !contains(box, anchor))
        .map((box) => ({
          left: box.left - LINE_CLEARANCE,
          top: box.top - LINE_CLEARANCE,
          width: box.width + 2 * LINE_CLEARANCE,
          height: box.height + 2 * LINE_CLEARANCE,
        })),
      ...obstacles(root, PANEL_TEXT_SELECTOR).filter(
        (box) => anchor === null || (!contains(anchor, box) && !contains(box, anchor)),
      ),
    ];
    const previous = layoutRef.current;
    const margin = viewport.width < 640 ? 4 : 8;
    const size = { width: card.offsetWidth, height: card.offsetHeight };
    // On a phone a pending decision owns the screen: the tip waits as a chip.
    const yields =
      viewport.width < 900 && document.querySelector('[data-decision="pending"]') !== null;
    // #628: a spot counts only when its line reaches the zone without crossing a battlefield.
    const at = yields
      ? null
      : (placeTip({
          viewport,
          anchor: target,
          size,
          obstacles: blocked,
          lineObstacles: anchor === null ? [] : cards,
          bounds: viewport,
          gap: GAP,
          margin,
          current: previous.mode === "placed" ? previous.at : null,
        })?.at ?? null);
    let next: Layout;
    if (at !== null) next = { mode: "placed", at, anchor, size, cards };
    else {
      const chipSize = { width: chip.offsetWidth, height: chip.offsetHeight };
      const current = previous.mode === "waiting" ? previous.at : null;
      // The chip goes to free space; on a board with none it may sit on an
      // empty stretch of a zone, never on a card or a control.
      const chipLine = (point: Point) =>
        anchor === null ||
        clearRoute({ left: point.x, top: point.y, ...chipSize }, anchor, cards, 8, viewport) !==
          null;
      const chipAt =
        placeCoachMark({
          viewport,
          anchor: target,
          size: chipSize,
          obstacles: blocked,
          gap: 4,
          margin,
          current,
          accept: chipLine,
        }) ??
        placeCoachMark({
          viewport,
          anchor: target,
          size: chipSize,
          obstacles: blocked,
          gap: 4,
          margin,
          current,
        }) ??
        placeCoachMark({
          viewport,
          anchor: target,
          size: chipSize,
          obstacles: [...controls, ...cards.filter((box) => !sidePanel.includes(box))],
          gap: 4,
          margin,
          current,
        });
      // Opened on request the tip may cover the board: the scrim keeps the table out of reach.
      const openAt = placeCoachMark({
        viewport,
        anchor: target,
        size,
        obstacles: [],
        gap: GAP,
        margin,
      }) ?? { x: margin, y: margin };
      next =
        chipAt === null
          ? { mode: "hidden" }
          : { mode: "waiting", at: chipAt, anchor, size, cards, chipSize, openAt };
    }
    if (!sameLayout(previous, next)) setLayout(next);
  }, [anchorsKey]);

  // Measure before paint, then again whenever the board changes under the tip.
  // A change can move controls for a while without touching the DOM (images
  // loading, panels easing in), so each one keeps measuring for a few frames.
  useLayoutEffect(() => {
    place();
    const settle = createSettleLoop(
      place,
      (callback) => window.requestAnimationFrame(callback),
      (handle) => window.cancelAnimationFrame(handle),
    );
    const schedule = () => settle.schedule();
    schedule();
    const root = rootRef.current;
    const mutations = new MutationObserver((records) => {
      if (records.every((record) => root?.contains(record.target))) return;
      schedule();
    });
    mutations.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        "inert",
        "aria-hidden",
        "hidden",
        "data-collapsed",
        "data-layout",
        "data-modal",
      ],
    });
    window.addEventListener("resize", schedule);
    document.addEventListener("transitionend", schedule, true);
    document.addEventListener("animationend", schedule, true);
    document.addEventListener("load", schedule, true);
    return () => {
      settle.cancel();
      mutations.disconnect();
      window.removeEventListener("resize", schedule);
      document.removeEventListener("transitionend", schedule, true);
      document.removeEventListener("animationend", schedule, true);
      document.removeEventListener("load", schedule, true);
    };
  }, [place]);

  // Closing hands focus back to the chip once it is visible again.
  const returnFocus = useRef(false);
  useEffect(() => {
    if (open || !returnFocus.current) return;
    returnFocus.current = false;
    chipRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setOpen(false);
      returnFocus.current = true;
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open]);

  const mode = layout.mode;
  const expanded = open && mode === "waiting";
  const anchor = mode === "placed" || mode === "waiting" ? layout.anchor : null;
  const showCard = mode === "placed" || expanded;
  const cardAt = mode === "placed" ? layout.at : expanded ? layout.openAt : null;
  // The card, or the chip while it waits, is tied to its zone by a line that
  // runs around the cards on the table, never across one.
  // Lines stay on screen; the layout is redone on resize, so this is current.
  const bounds =
    typeof window === "undefined"
      ? undefined
      : { width: window.innerWidth, height: window.innerHeight };
  // #628: with no clear route (an opened chip over the scrim) no line is drawn:
  // a line never runs across a battlefield or a card.
  const line =
    anchor === null
      ? null
      : showCard && cardAt !== null && (mode === "placed" || mode === "waiting")
        ? clearRoute(
            { left: cardAt.x, top: cardAt.y, ...layout.size },
            anchor,
            layout.cards,
            8,
            bounds,
          )
        : mode === "waiting"
          ? clearRoute(
              { left: layout.at.x, top: layout.at.y, ...layout.chipSize },
              anchor,
              layout.cards,
              8,
              bounds,
            )
          : null;
  const end = line === null ? null : line[line.length - 1]!;

  return (
    <div
      ref={rootRef}
      className={styles.coach}
      data-testid="coach-mark"
      data-state={expanded ? "open" : mode}
      data-kind={kind}
      data-tip={id}
    >
      {expanded ? (
        <div className={styles.coachScrim} aria-hidden="true" onClick={() => setOpen(false)} />
      ) : null}
      {/* A tutorial step points at its zone even while it waits as a chip (#688). */}
      {(showCard || (kind === "tutorial" && mode === "waiting")) && anchor !== null ? (
        <span
          className={styles.coachZone}
          aria-hidden="true"
          style={{
            left: anchor.left - 4,
            top: anchor.top - 4,
            width: anchor.width + 8,
            height: anchor.height + 8,
          }}
        />
      ) : null}
      {line !== null ? (
        <svg className={styles.coachLine} aria-hidden="true" focusable="false">
          <polyline points={line.map((point) => `${point.x},${point.y}`).join(" ")} />
          <circle cx={end!.x} cy={end!.y} r={3} />
        </svg>
      ) : null}
      <aside
        ref={cardRef}
        className={styles.tip}
        data-testid={labels.card}
        data-tip={id}
        data-shown={showCard ? "true" : undefined}
        role={expanded ? "dialog" : undefined}
        aria-modal={expanded ? true : undefined}
        aria-label={`${title} ${labels.noun}`}
        aria-hidden={showCard ? undefined : true}
        style={cardAt === null ? undefined : { left: cardAt.x, top: cardAt.y }}
      >
        <div className={styles.tipText}>
          <p className={styles.tipEyebrow}>{eyebrow}</p>
          <h2 className={styles.tipTitle}>{title}</h2>
          <p className={styles.tipBody}>{body}</p>
        </div>
        <div className={styles.tipActions}>
          {actions(showCard)}
          {expanded ? (
            <button
              ref={closeRef}
              type="button"
              className={styles.tipDismiss}
              onClick={() => {
                setOpen(false);
                returnFocus.current = true;
              }}
            >
              Later
            </button>
          ) : null}
        </div>
      </aside>
      <button
        ref={chipRef}
        type="button"
        className={styles.coachChip}
        data-testid={labels.chip}
        data-shown={mode === "waiting" && !open ? "true" : undefined}
        aria-hidden={mode === "waiting" && !open ? undefined : true}
        tabIndex={mode === "waiting" && !open ? undefined : -1}
        aria-label={`Show ${labels.noun}: ${title}`}
        style={mode === "waiting" ? { left: layout.at.x, top: layout.at.y } : undefined}
        onClick={() => setOpen(true)}
      >
        <span className={styles.coachChipMark} aria-hidden="true">
          ?
        </span>
        {title}
      </button>
    </div>
  );
}
