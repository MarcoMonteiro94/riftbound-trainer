"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { TipCopy } from "@/lib/sim/client/onboarding-tips";
import { CARD_SELECTOR, placeCoachMark, route, type Box, type Point } from "./coach-placement";
import styles from "./help.module.css";

/** One zone the overlay explains: the first selector on screen is its anchor. */
interface Callout {
  readonly id: string;
  readonly title: string;
  readonly text: string;
  readonly anchors: readonly string[];
}

const CALLOUTS: readonly Callout[] = [
  {
    id: "battlefields",
    title: "Battlefields",
    text: "Move units here. Conquer or hold one to score.",
    anchors: ['[data-testid="table"] [data-area="battlefields"]'],
  },
  {
    id: "runes",
    title: "Runes",
    text: "Exhaust for Energy, recycle for Power.",
    anchors: ['[data-area="you"] section[aria-label$=": Runes"]'],
  },
  {
    id: "base",
    title: "Base",
    text: "Units enter play here, then move out.",
    anchors: ['[data-area="you"] section[aria-label="Your Base"]'],
  },
  {
    id: "legend",
    title: "Legend and Champion",
    text: "Your Legend's ability and your Champion.",
    anchors: [
      '[data-area="you"] section[aria-label="Your Legend"]',
      '[data-area="you"] section[aria-label="Your Champion Zone"]',
    ],
  },
  {
    id: "piles",
    title: "Deck and Trash",
    text: "Draw from the deck; spent cards go to the trash.",
    anchors: ['[data-area="you"] section[aria-label$=": Piles"]'],
  },
  {
    id: "score",
    title: "Score",
    text: "First to the victory score wins.",
    anchors: ['[data-testid="score-track-you"]'],
  },
  {
    id: "hand",
    title: "Hand",
    text: "Tap a card to play it; drag it to a zone.",
    anchors: ['[data-area="you"] [data-area="hand"]', '[data-area="hand"]'],
  },
  {
    id: "turn",
    title: "End Turn and Pass",
    text: "Ends your turn, or passes Priority on the Chain.",
    anchors: ['[data-testid="chain-action"]'],
  },
  {
    id: "chain",
    title: "Chain",
    text: "Spells wait here until both players pass.",
    anchors: ['section[aria-label="Chain"]'],
  },
];

const GAP = 6;

function shown(element: Element): boolean {
  if (element.closest('[inert], [aria-hidden="true"], [hidden]')) return false;
  const rect = element.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return false;
  if (rect.bottom <= 0 || rect.right <= 0) return false;
  if (rect.top >= window.innerHeight || rect.left >= window.innerWidth) return false;
  return window.getComputedStyle(element).visibility !== "hidden";
}

/** The visible part of an element's box, clipped to the viewport. */
function visibleBox(element: Element): Box {
  const rect = element.getBoundingClientRect();
  const left = Math.max(0, rect.left);
  const top = Math.max(0, rect.top);
  const right = Math.min(window.innerWidth, rect.right);
  const bottom = Math.min(window.innerHeight, rect.bottom);
  return {
    left: Math.round(left),
    top: Math.round(top),
    width: Math.round(right - left),
    height: Math.round(bottom - top),
  };
}

function findAnchor(callout: Callout, root: Element): Box | null {
  for (const selector of callout.anchors) {
    for (const element of document.querySelectorAll(selector)) {
      if (root.contains(element) || !shown(element)) continue;
      return visibleBox(element);
    }
  }
  return null;
}

interface Placed {
  readonly id: string;
  readonly at: Point;
  readonly anchor: Box;
  readonly size: { readonly width: number; readonly height: number };
}

interface Layout {
  readonly panel: Point;
  /** Cards on the table and the other cards of the overlay: lines go around them. */
  readonly blockers: readonly Box[];
  /** The lines stay on screen. */
  readonly viewport: { readonly width: number; readonly height: number };
  readonly callouts: readonly Placed[];
}

export interface HelpOverlayProps {
  /** The first-match tip waiting for this phase, if any: read here when the board had no room for it. */
  readonly tip: TipCopy | null;
  readonly onClose: () => void;
  readonly onOpenGlossary: () => void;
  readonly onReplayTips: () => void;
}

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * Help overlay (#577), after RiftAtlas's: the board dims and a short card
 * beside each zone, tied to it by a line, says what the zone is for. A small
 * panel opens the glossary and replays the first-match tips. It opens from
 * the Help button, never on its own, and closes with Escape or Close.
 */
export function HelpOverlay({ tip, onClose, onOpenGlossary, onReplayTips }: HelpOverlayProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [layout, setLayout] = useState<Layout | null>(null);

  const place = useCallback(() => {
    const root = rootRef.current;
    const panel = panelRef.current;
    if (root === null || panel === null) return;
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const margin = viewport.width < 640 ? 4 : 8;
    const found = CALLOUTS.flatMap((callout) => {
      const anchor = findAnchor(callout, root);
      const element = root.querySelector<HTMLElement>(`[data-callout="${callout.id}"]`);
      if (anchor === null || element === null) return [];
      return [
        {
          id: callout.id,
          anchor,
          size: { width: element.offsetWidth, height: element.offsetHeight },
        },
      ];
    });
    const anchors = found.map((item) => item.anchor);
    const panelSize = { width: panel.offsetWidth, height: panel.offsetHeight };
    // Phones: the panel is a strip at the top (the opponent's half, which no
    // callout explains); larger screens: the free spot nearest the centre.
    const compact = viewport.width < 640 || viewport.height <= 500;
    const home = compact
      ? { left: viewport.width / 2, top: 0, width: 0, height: 0 }
      : { left: viewport.width / 2, top: viewport.height / 2, width: 0, height: 0 };
    const panelAt = placeCoachMark({
      viewport,
      anchor: home,
      size: panelSize,
      obstacles: anchors,
      gap: GAP,
      margin,
    }) ?? {
      x: Math.max(margin, Math.round((viewport.width - panelSize.width) / 2)),
      y: compact ? margin : Math.max(margin, Math.round((viewport.height - panelSize.height) / 2)),
    };
    const taken: Box[] = [{ left: panelAt.x, top: panelAt.y, ...panelSize }];
    const callouts: Placed[] = [];
    // Smallest zones first: they have the least room around them.
    const order = [...found].sort(
      (a, b) => a.anchor.width * a.anchor.height - b.anchor.width * b.anchor.height,
    );
    // Cards on the table stay in sight: a callout sits on one only when nothing else fits.
    const cards: Box[] = [];
    for (const element of document.querySelectorAll(CARD_SELECTOR)) {
      if (root.contains(element) || !shown(element)) continue;
      cards.push(visibleBox(element));
    }
    // The battlefields span the middle of the table: their empty stretches
    // are the free space the other callouts use.
    const zones = found.filter((item) => item.id !== "battlefields").map((item) => item.anchor);
    for (const item of order) {
      const at = [[...zones, ...cards, ...taken], [...cards, ...taken], taken].reduce<Point | null>(
        (spot, obstacles) =>
          spot ??
          placeCoachMark({
            viewport,
            anchor: item.anchor,
            size: item.size,
            obstacles,
            gap: GAP,
            margin,
          }),
        null,
      );
      if (at === null) continue;
      taken.push({ left: at.x, top: at.y, ...item.size });
      callouts.push({ id: item.id, at, anchor: item.anchor, size: item.size });
    }
    setLayout({ panel: panelAt, callouts, blockers: [...cards, ...taken], viewport });
  }, []);

  useLayoutEffect(() => {
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [place]);

  // The panel is hidden while it is measured: focus it once it is placed.
  const placedOnce = layout !== null;
  useEffect(() => {
    if (placedOnce) closeRef.current?.focus();
  }, [placedOnce]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      const panel = panelRef.current;
      if (event.key !== "Tab" || panel === null) return;
      const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !panel.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const placed = new Map(layout?.callouts.map((item) => [item.id, item]) ?? []);

  return (
    <div
      ref={rootRef}
      className={styles.helpOverlay}
      data-testid="help-overlay"
      data-state={layout === null ? "measuring" : "placed"}
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-overlay-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <svg className={styles.coachLine} aria-hidden="true" focusable="false">
        {layout?.callouts.map((item) => {
          const own = { left: item.at.x, top: item.at.y, ...item.size };
          const line = route(
            own,
            item.anchor,
            layout.blockers.filter((box) => !(box.left === own.left && box.top === own.top)),
            8,
            layout.viewport,
          );
          const end = line[line.length - 1]!;
          return (
            <g key={item.id}>
              <rect
                className={styles.helpZone}
                x={item.anchor.left + 1}
                y={item.anchor.top + 1}
                width={Math.max(0, item.anchor.width - 2)}
                height={Math.max(0, item.anchor.height - 2)}
                rx={6}
              />
              <polyline points={line.map((point) => `${point.x},${point.y}`).join(" ")} />
              <circle cx={end.x} cy={end.y} r={3} />
            </g>
          );
        })}
      </svg>
      <ul className={styles.helpCallouts} aria-label="Board zones">
        {CALLOUTS.map((callout) => {
          const at = placed.get(callout.id);
          return (
            <li
              key={callout.id}
              className={styles.helpCallout}
              data-callout={callout.id}
              data-shown={at !== undefined ? "true" : undefined}
              aria-hidden={layout !== null && at === undefined ? true : undefined}
              style={at === undefined ? undefined : { left: at.at.x, top: at.at.y }}
            >
              <strong className={styles.helpCalloutTitle}>{callout.title}</strong>
              <span className={styles.helpCalloutText}>{callout.text}</span>
            </li>
          );
        })}
      </ul>
      <section
        ref={panelRef}
        className={styles.helpPanel}
        data-testid="help-panel"
        style={layout === null ? undefined : { left: layout.panel.x, top: layout.panel.y }}
      >
        <p className={styles.eyebrow}>Match help</p>
        <h2 id="help-overlay-title" className={styles.helpPanelTitle}>
          The board
        </h2>
        {tip !== null ? (
          <div className={styles.helpTip} data-testid="help-tip">
            <strong>{tip.title}</strong>
            <span>{tip.body}</span>
          </div>
        ) : null}
        <div className={styles.helpPanelActions}>
          <button type="button" className={styles.replayButton} onClick={onOpenGlossary}>
            Glossary
          </button>
          <button type="button" className={styles.replayButton} onClick={onReplayTips}>
            Replay tips
          </button>
          <button ref={closeRef} type="button" className={styles.closeButton} onClick={onClose}>
            Close help
          </button>
        </div>
      </section>
    </div>
  );
}
