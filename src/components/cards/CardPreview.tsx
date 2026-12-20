"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { CardImage } from "./CardImage";
import { RulesText } from "./RulesText";
import styles from "./card-preview.module.css";

/** What the preview shows: only the printed card, never table state. */
export interface PreviewCard {
  readonly name: string;
  /** "Unit", "Spell"… */
  readonly typeLine?: string | null;
  readonly imageUrl: string | null;
  readonly rulesText: readonly string[];
  /** A Battlefield is printed landscape. */
  readonly landscape?: boolean;
}

/** Hover opens after a short delay, so crossing the table does not flash previews. */
export const HOVER_DELAY_MS = 250;
/** A touch held this long opens the preview instead of acting. */
export const LONG_PRESS_MS = 500;
/** The finger lifting right after the press must not close the dialog it just opened. */
const CLOSE_GUARD_MS = 350;
/** Moving more than this (px) is a scroll or a drag, not a press. */
const MOVE_TOLERANCE = 10;

/**
 * #638: hover is for screens where some input can hover. A phone (and Chrome's
 * touch emulation, which still sends mouse pointers) has none: there a mouse
 * pointer left resting on a card after a tap would open the hover preview and
 * nothing would ever move it away. jsdom and old browsers without matchMedia keep hover.
 */
function canHover(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true;
  return window.matchMedia("(any-hover: hover)").matches;
}

export type PreviewPlacement = "auto" | "center" | "hand" | "beside";

interface Open {
  /**
   * hover: a mouse over the card. peek: a tap on a phone, beside the action
   * the tap started (it never blocks the table). touch: a long press, a modal
   * dialog. dialog: opened by click or keyboard (catalog tiles, "View card").
   */
  readonly mode: "hover" | "peek" | "touch" | "dialog";
  readonly rect: DOMRect;
  readonly trigger: HTMLElement | null;
  readonly placement: PreviewPlacement;
}

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface CardPreviewBind {
  readonly onPointerEnter: (e: PointerEvent<HTMLElement>) => void;
  readonly onPointerLeave: (e: PointerEvent<HTMLElement>) => void;
  readonly onPointerDown: (e: PointerEvent<HTMLElement>) => void;
  readonly onPointerMove: (e: PointerEvent<HTMLElement>) => void;
  readonly onPointerUp: (e: PointerEvent<HTMLElement>) => void;
  readonly onPointerCancel: () => void;
  readonly onContextMenu: (e: MouseEvent<HTMLElement>) => void;
  readonly onClickCapture: (e: MouseEvent<HTMLElement>) => void;
  readonly onClick: (e: MouseEvent<HTMLElement>) => void;
}

export interface CardPreviewOptions {
  /** Click or keyboard activation opens the preview as a dialog (catalog tiles). */
  readonly clickToOpen?: boolean;
  /**
   * With `clickToOpen`, a mouse or pen click opens the hover panel instead, which
   * closes when the pointer leaves; the keyboard and touch keep the dialog (#642:
   * the battlefield art, whose dialog blocked the table until Esc).
   */
  readonly mouseClickHovers?: boolean;
  /** Dialog-only actions under the rules text (e.g. "Add to deck…"). */
  readonly actions?: ReactNode;
  /** Shown beside the card, e.g. why an unplayable hand card cannot be played now. */
  readonly notice?: string | null;
  /** Hover opens the floating panel (default true; off for an explicit "View card" button). */
  readonly hover?: boolean;
  /** Where the hover panel floats: beside the trigger, over the field center or by the hand. */
  readonly placement?: PreviewPlacement;
  /** A short tap on touch also opens the floating peek (default true; off where the tap picks). */
  readonly peek?: boolean;
  /**
   * #725: a mouse or pen click opens the large dialog when the card is not part
   * of a control (a button, link or summary around it plays, selects or opens
   * something else, and keeps its click).
   */
  readonly clickWhenInert?: boolean;
}

/** An ancestor that already owns the click: the card is inside a control. */
const CONTROL = 'button, a[href], summary, label, [role="button"]';

/**
 * Large card preview: hover on a mouse, long press on touch. Spread `bind` on
 * the element that shows the small card and render `portal` next to it.
 * `card` null (a hidden or Facedown card) turns it all off: no handler acts
 * and nothing about the card is ever put in the DOM.
 */
export function useCardPreview(
  card: PreviewCard | null,
  options: CardPreviewOptions = {},
): {
  readonly bind: CardPreviewBind;
  readonly portal: ReactNode;
} {
  const [open, setOpen] = useState<Open | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const swallowClick = useRef(false);
  /** The tap started on a card whose peek was open: that tap closes it, not reopens it. */
  const closingPeek = useRef(false);
  /** The pointer of the press that led to the next click, if any (a keyboard click has none). */
  const pressedWith = useRef<string | null>(null);

  const clear = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    start.current = null;
  }, []);
  const close = useCallback(() => {
    clear();
    setOpen(null);
  }, [clear]);

  useEffect(() => clear, [clear]);
  const peeking = open?.mode === "peek";
  useEffect(() => {
    if (!peeking) return;
    // A peek closes on the next touch anywhere, on Esc and when the page moves.
    const onDown = () => setOpen((current) => (current?.mode === "peek" ? null : current));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onDown();
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onDown);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onDown);
    };
  }, [peeking]);
  const hovering = open?.mode === "hover";
  useEffect(() => {
    if (!hovering) return;
    // #541: a click anywhere (Move here, Play here…) is an action: the hover preview gets out of its way.
    const onDown = () => setOpen((current) => (current?.mode === "hover" ? null : current));
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [hovering]);
  const placement = options.placement ?? "auto";
  const canPeek = options.peek !== false && options.hover !== false && !options.clickToOpen;
  const arm = (mode: Open["mode"], target: HTMLElement, ms: number) => {
    clear();
    timer.current = setTimeout(() => {
      timer.current = null;
      if (mode === "touch") swallowClick.current = true;
      setOpen({
        mode,
        rect: target.getBoundingClientRect(),
        trigger: target,
        placement,
      });
    }, ms);
  };
  const openDialog = (target: HTMLElement) => {
    clear();
    setOpen({
      mode: "dialog",
      rect: target.getBoundingClientRect(),
      trigger: target,
      placement,
    });
  };

  const bind: CardPreviewBind = {
    onPointerEnter: (e) => {
      if (card === null || e.pointerType === "touch" || options.hover === false) return;
      if (!canHover()) return;
      arm("hover", e.currentTarget, HOVER_DELAY_MS);
    },
    onPointerLeave: (e) => {
      if (e.pointerType === "touch") return;
      setOpen((current) => (current?.mode === "hover" ? null : current));
      clear();
    },
    onPointerDown: (e) => {
      swallowClick.current = false;
      pressedWith.current = e.pointerType;
      closingPeek.current = peeking;
      if (card === null) return;
      if (e.pointerType === "touch") {
        arm("touch", e.currentTarget, LONG_PRESS_MS);
        start.current = { x: e.clientX, y: e.clientY };
      } else {
        // A click on a card is a play or a selection: get out of its way.
        close();
      }
    },
    onPointerMove: (e) => {
      const from = start.current;
      if (from === null) return;
      if (Math.hypot(e.clientX - from.x, e.clientY - from.y) > MOVE_TOLERANCE) clear();
    },
    onPointerUp: (e) => {
      // A short tap (the long press did not fire, the finger did not travel)
      // keeps its normal action and also peeks at the card.
      const tapped = e.pointerType === "touch" && timer.current !== null && start.current !== null;
      clear();
      if (!tapped || card === null || !canPeek || closingPeek.current) return;
      setOpen({
        mode: "peek",
        rect: e.currentTarget.getBoundingClientRect(),
        trigger: e.currentTarget,
        placement,
      });
    },
    onPointerCancel: clear,
    onContextMenu: (e) => {
      // Android raises the context menu on a long press: it would cover the preview.
      if (card !== null && (start.current !== null || open?.mode === "touch")) e.preventDefault();
    },
    onClickCapture: (e) => {
      // The preview layer is a portal: its clicks bubble through the card in React's tree.
      if (!swallowClick.current || !e.currentTarget.contains(e.target as Node)) return;
      swallowClick.current = false;
      e.stopPropagation();
      e.preventDefault();
    },
    onClick: (e) => {
      const pointerType = e.detail > 0 ? pressedWith.current : null;
      pressedWith.current = null;
      if (card === null) return;
      // #893: keyboard activation (Enter/Space on the card's own View button) has no
      // pointer and detail 0; a programmatic click bubbling from a child is not it.
      const keyboardActivation = pointerType === null && e.target === e.currentTarget;
      if (
        options.clickWhenInert &&
        !options.clickToOpen &&
        (pointerType === "mouse" || pointerType === "pen" || keyboardActivation) &&
        e.currentTarget.parentElement?.closest(CONTROL) == null
      ) {
        openDialog(e.currentTarget);
        return;
      }
      if (!options.clickToOpen) return;
      if (
        options.mouseClickHovers &&
        (pointerType === "mouse" || pointerType === "pen") &&
        canHover()
      ) {
        clear();
        setOpen({
          mode: "hover",
          rect: e.currentTarget.getBoundingClientRect(),
          trigger: e.currentTarget,
          placement,
        });
        return;
      }
      openDialog(e.currentTarget);
    },
  };

  const portal =
    // A card that turns hidden while its preview is open (card null) shows nothing.
    card !== null && open !== null && typeof document !== "undefined"
      ? createPortal(
          <PreviewLayer
            card={card}
            open={open}
            actions={options.actions}
            notice={options.notice ?? null}
            onClose={close}
          />,
          document.body,
        )
      : null;
  return { bind, portal };
}

const GAP = 12;
const MARGIN = 8;
/** The floating preview: about three times a table card at 1440 (RiftAtlas uses 258). */
const WIDTH = 260;
/** The source art is 744px wide: at DPR 2 the preview asks for all of it (a 372px hint). */
const FULL_ART_SIZES = "372px";
/** A peek narrower than this is unreadable: it goes over the field center instead. */
const MIN_PEEK_WIDTH = 150;
/** Printed card height over width (5:7), and a Battlefield's (7:5). */
const PORTRAIT_RATIO = 1.4;
const LANDSCAPE_RATIO = 5 / 7;

interface Band {
  readonly top: number;
  readonly bottom: number;
}

/**
 * The tallest vertical strip of `area` that no obstacle crosses. Obstacles
 * are taken across the whole width: the peek is centered and wide, so a
 * button anywhere on that row would sit under it.
 */
export function freeBand(area: Band, obstacles: readonly Band[]): Band {
  const cuts = obstacles
    .filter((o) => o.bottom > area.top && o.top < area.bottom)
    .toSorted((a, b) => a.top - b.top);
  let best: Band = { top: area.top, bottom: area.top };
  let cursor = area.top;
  for (const o of cuts) {
    if (o.top - cursor > best.bottom - best.top) best = { top: cursor, bottom: o.top };
    cursor = Math.max(cursor, o.bottom);
  }
  if (area.bottom - cursor > best.bottom - best.top) best = { top: cursor, bottom: area.bottom };
  return best;
}

interface PeekBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  /** Where the dimmed table starts (it stays off the actions), or null for no dim. */
  readonly dimTop: number | null;
}

/**
 * Where a phone peek goes, in order: a strip of the field clear of the tapped
 * card and of the open actions; a strip clear of the actions only (the table
 * dims); the field center (dimmed).
 */
function peekBox(trigger: DOMRect, ratio: number): PeekBox {
  const fieldRect = document
    .querySelector<HTMLElement>('[data-area="field"]')
    ?.getBoundingClientRect();
  const area = fieldRect ?? new DOMRect(0, 0, window.innerWidth, window.innerHeight);
  const avoid = [...document.querySelectorAll<HTMLElement>("[data-preview-avoid]")]
    .map((element) => element.getBoundingClientRect())
    .filter(
      (rect) =>
        rect.width > 0 && rect.height > 0 && rect.right > area.left && rect.left < area.right,
    );
  const span = (rect: DOMRect): Band => ({ top: rect.top - MARGIN, bottom: rect.bottom + MARGIN });
  const field: Band = { top: area.top + MARGIN, bottom: area.bottom - MARGIN };
  const maxWidth = Math.min(WIDTH, area.width - 2 * MARGIN);
  const centerX = (w: number) => area.left + (area.width - w) / 2;
  const fitIn = (band: Band, dim: boolean): PeekBox | null => {
    const width = Math.min(maxWidth, (band.bottom - band.top) / ratio);
    if (width < MIN_PEEK_WIDTH) return null;
    const top = band.top + (band.bottom - band.top - width * ratio) / 2;
    return { left: centerX(width), top, width, dimTop: dim ? band.top - MARGIN : null };
  };
  return (
    // Clear of the tapped card and of the open actions (the confirm button)…
    fitIn(freeBand(field, [trigger, ...avoid].map(span)), false) ??
    // …or, on a short screen, over the card but still clear of the actions, on a dimmed table…
    fitIn(freeBand(field, avoid.map(span)), true) ??
    // …or over the field center.
    centered()
  );
  function centered(): PeekBox {
    const width = Math.min(maxWidth, (area.height - 2 * MARGIN) / ratio);
    return {
      left: centerX(width),
      top: area.top + (area.height - width * ratio) / 2,
      width,
      dimTop: 0,
    };
  }
}

/** #763: what a hover preview must never cover: the pending decision and the error toast. */
const DECISION_SELECTOR = '[data-testid="decision"][data-preview-avoid], [data-top-toast]';

/** Whether `box` overlaps a pending decision (or a toast) on screen. */
export function coversDecision(box: DOMRect): boolean {
  return [...document.querySelectorAll<HTMLElement>(DECISION_SELECTOR)].some((el) => {
    const r = el.getBoundingClientRect();
    return (
      r.width > 0 &&
      r.height > 0 &&
      Math.min(box.right, r.right) - Math.max(box.left, r.left) > 1 &&
      Math.min(box.bottom, r.bottom) - Math.max(box.top, r.top) > 1
    );
  });
}

const ZONE_SELECTOR = '[data-area="battlefield"]';

/**
 * #541: a battlefield's large preview opens beside the zone it belongs to, never
 * over its units or over the showdown card and the open actions
 * (`data-preview-avoid`). Tries right, left, above, below the zone, inside the
 * field; with no free spot, the one that covers the least.
 */
export function besideBox(
  open: { readonly rect: DOMRect; readonly trigger: HTMLElement | null },
  box: { readonly width: number; readonly height: number },
  field: DOMRect,
): { left: number; top: number } {
  const zone =
    open.trigger?.closest<HTMLElement>(ZONE_SELECTOR)?.getBoundingClientRect() ?? open.rect;
  const avoid = [
    zone,
    ...[...document.querySelectorAll<HTMLElement>("[data-preview-avoid]")].map((el) =>
      el.getBoundingClientRect(),
    ),
  ].filter((r) => r.width > 0 && r.height > 0);
  const minX = Math.max(MARGIN, field.left);
  const maxX = Math.min(window.innerWidth - box.width - MARGIN, field.right - box.width);
  const minY = Math.max(MARGIN, field.top);
  const maxY = Math.min(window.innerHeight - box.height - MARGIN, field.bottom - box.height);
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, Math.max(lo, hi)));
  const midX = zone.left + zone.width / 2 - box.width / 2;
  const midY = zone.top + zone.height / 2 - box.height / 2;
  const candidates = [
    { left: zone.right + GAP, top: midY },
    { left: zone.left - GAP - box.width, top: midY },
    { left: midX, top: zone.top - GAP - box.height },
    { left: midX, top: zone.bottom + GAP },
  ].map((c) => ({ left: clamp(c.left, minX, maxX), top: clamp(c.top, minY, maxY) }));
  const overlap = (c: { left: number; top: number }) =>
    avoid.reduce((sum, r) => {
      const w = Math.min(c.left + box.width, r.right) - Math.max(c.left, r.left);
      const h = Math.min(c.top + box.height, r.bottom) - Math.max(c.top, r.top);
      return sum + (w > 0 && h > 0 ? w * h : 0);
    }, 0);
  return candidates.reduce((best, c) => (overlap(c) < overlap(best) ? c : best));
}

interface InertSnapshot {
  readonly element: HTMLElement;
  readonly hadInert: boolean;
  readonly ariaHidden: string | null;
}

/**
 * #1068: while the preview dialog is open the rest of the app is inert and
 * hidden from assistive tech. The portal lives on `body`, so every sibling
 * branch and any main landmark get the attributes; values already present
 * (e.g. a modal underneath) are restored exactly on close/unmount.
 */
function isolateBackground(overlay: HTMLElement): () => void {
  const changes: InertSnapshot[] = [];
  const seen = new Set<HTMLElement>();
  const hide = (element: HTMLElement) => {
    if (seen.has(element) || element === overlay || element.contains(overlay)) return;
    seen.add(element);
    changes.push({
      element,
      hadInert: element.hasAttribute("inert"),
      ariaHidden: element.getAttribute("aria-hidden"),
    });
    element.setAttribute("inert", "");
    element.setAttribute("aria-hidden", "true");
  };
  let branch: HTMLElement = overlay;
  while (branch.parentElement !== null && branch.parentElement !== document.body) {
    branch = branch.parentElement;
  }
  for (const child of Array.from(document.body.children)) {
    if (child instanceof HTMLElement && child !== branch) hide(child);
  }
  for (const landmark of Array.from(
    document.querySelectorAll<HTMLElement>("main, [role='main'], [data-testid='match-table']"),
  )) {
    hide(landmark);
  }
  return () => {
    for (const change of changes) {
      if (!change.hadInert) change.element.removeAttribute("inert");
      if (change.ariaHidden === null) change.element.removeAttribute("aria-hidden");
      else change.element.setAttribute("aria-hidden", change.ariaHidden);
    }
  };
}

/** Whether `target` sits inside a vertically scrollable part of the dialog. */
function isScrollableWithin(target: EventTarget | null, boundary: HTMLElement): boolean {
  let node = target instanceof Element ? target : null;
  while (node !== null && node !== boundary) {
    if (node instanceof HTMLElement) {
      const style = window.getComputedStyle(node);
      if (
        (style.overflowY === "auto" || style.overflowY === "scroll") &&
        node.scrollHeight > node.clientHeight + 1
      ) {
        return true;
      }
    }
    node = node.parentElement;
  }
  return false;
}

/**
 * #1068: locks document scrolling while the modal preview is open. Fixing the
 * body at the current offset keeps the visual position and stops wheel, touch,
 * keyboard and programmatic scroll, including on iOS; the scrollbar width is
 * compensated so the page behind does not shift. Wheel/touch on the backdrop
 * are blocked without freezing scrolling inside the preview's own panel, and
 * everything (styles and offset) is restored on close/unmount/Esc.
 */
function lockDocumentScroll(backdrop: HTMLElement): () => void {
  const html = document.documentElement;
  const body = document.body;
  const scrollX = window.scrollX;
  const scrollY = window.scrollY;
  const scrollbarWidth =
    html.clientWidth > 0 ? Math.max(0, window.innerWidth - html.clientWidth) : 0;
  const previous = {
    htmlOverflow: html.style.overflow,
    bodyOverflow: body.style.overflow,
    bodyPosition: body.style.position,
    bodyTop: body.style.top,
    bodyLeft: body.style.left,
    bodyRight: body.style.right,
    bodyWidth: body.style.width,
    bodyPaddingRight: body.style.paddingRight,
  };
  if (scrollbarWidth > 0) {
    const padding = Number.parseFloat(window.getComputedStyle(body).paddingRight) || 0;
    body.style.paddingRight = `${padding + scrollbarWidth}px`;
  }
  html.style.overflow = "hidden";
  body.style.overflow = "hidden";
  body.style.position = "fixed";
  body.style.top = `-${scrollY}px`;
  body.style.left = "0";
  body.style.right = "0";
  body.style.width = "auto";
  const onWheel = (event: WheelEvent) => {
    if (event.ctrlKey || isScrollableWithin(event.target, backdrop)) return;
    event.preventDefault();
  };
  const onTouchMove = (event: TouchEvent) => {
    if (isScrollableWithin(event.target, backdrop)) return;
    if (event.cancelable) event.preventDefault();
  };
  backdrop.addEventListener("wheel", onWheel, { passive: false });
  backdrop.addEventListener("touchmove", onTouchMove, { passive: false });
  return () => {
    backdrop.removeEventListener("wheel", onWheel);
    backdrop.removeEventListener("touchmove", onTouchMove);
    html.style.overflow = previous.htmlOverflow;
    body.style.overflow = previous.bodyOverflow;
    body.style.position = previous.bodyPosition;
    body.style.top = previous.bodyTop;
    body.style.left = previous.bodyLeft;
    body.style.right = previous.bodyRight;
    body.style.width = previous.bodyWidth;
    body.style.paddingRight = previous.bodyPaddingRight;
    if (scrollX !== 0 || scrollY !== 0) window.scrollTo(scrollX, scrollY);
  };
}

function PreviewLayer({
  card,
  open,
  actions,
  notice,
  onClose,
}: {
  readonly card: PreviewCard;
  readonly open: Open;
  readonly actions?: ReactNode;
  readonly notice: string | null;
  readonly onClose: () => void;
}) {
  const modal = open.mode === "touch" || open.mode === "dialog";
  const touch = open.mode === "touch";
  const peek = open.mode === "peek";
  const [dimTop, setDimTop] = useState<number | null>(null);
  // The small card's art is already loaded: it shows under the large one while that loads.
  const [placeholder] = useState(() => {
    const image = open.trigger?.querySelector<HTMLImageElement>('img[data-testid="card-art"]');
    // #763: a turned print has no upright small copy to borrow.
    return image?.closest("[data-turned]") ? null : image?.currentSrc || null;
  });
  const frame = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (modal || frame.current === null) return;
    const element = frame.current;
    const fit = () => {
      if (peek) {
        const ratio = card.landscape ? LANDSCAPE_RATIO : PORTRAIT_RATIO;
        const box = peekBox(open.rect, ratio);
        element.style.width = `${box.width}px`;
        element.style.left = `${box.left}px`;
        element.style.top = `${Math.max(MARGIN, box.top)}px`;
        setDimTop(box.dimTop);
        return;
      }
      const box = element.getBoundingClientRect();
      if (open.placement !== "auto") {
        const field = document
          .querySelector<HTMLElement>('[data-area="field"]')
          ?.getBoundingClientRect();
        if (field) {
          let left: number;
          let top: number;
          if (open.placement === "beside") {
            ({ left, top } = besideBox(open, box, field));
          } else if (open.placement === "center") {
            left = field.left + (field.width - box.width) / 2;
            top = field.top + (field.height - box.height) / 2;
          } else {
            // Beside the hand, anchored to the right edge of the field.
            left = field.right - box.width - 16;
            top = open.rect.top + open.rect.height / 2 - box.height / 2;
          }
          element.style.left = `${Math.max(
            MARGIN,
            Math.min(left, window.innerWidth - box.width - MARGIN),
          )}px`;
          element.style.top = `${Math.max(
            MARGIN,
            Math.min(top, window.innerHeight - box.height - MARGIN),
          )}px`;
          return;
        }
      }
      const desiredTop = open.rect.top + open.rect.height / 2 - 160;
      element.style.top = `${Math.max(
        MARGIN,
        Math.min(desiredTop, window.innerHeight - box.height - MARGIN),
      )}px`;
    };
    // #763: a hover preview that would sit over a pending decision gets out of its way,
    // also when the decision opens under a pointer that stays on the card.
    const guard = () => {
      if (open.mode === "hover" && coversDecision(element.getBoundingClientRect())) onClose();
    };
    fit();
    guard();
    const watcher =
      typeof MutationObserver === "undefined" ? null : new MutationObserver(() => (fit(), guard()));
    watcher?.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-preview-avoid"],
    });
    // Art fallback and text wrapping can change the panel's height after it opens.
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    observer?.observe(element);
    window.addEventListener("resize", fit);
    return () => {
      observer?.disconnect();
      watcher?.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [open, modal, touch, peek, card.landscape, onClose]);
  // The layer is a portal, but React bubbles its events to the card (and the
  // button around it): a tap on the backdrop must never play or select it.
  const contain = (e: { stopPropagation: () => void }) => e.stopPropagation();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!modal) return;
    // A touch long press must ignore the finger lifting right after it; a click or key press is ready at once.
    const id = touch ? setTimeout(() => setReady(true), CLOSE_GUARD_MS) : null;
    const trigger = open.trigger;
    const withinDialog = dialogRef.current;
    const unlockScroll = withinDialog === null ? null : lockDocumentScroll(withinDialog);
    const restoreBackground = withinDialog === null ? null : isolateBackground(withinDialog);
    closeRef.current?.focus();
    const focusable = () =>
      withinDialog === null || typeof document === "undefined"
        ? []
        : [...withinDialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
            (element) => !element.hasAttribute("disabled") && element.tabIndex !== -1,
          );
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== "Tab" || withinDialog === null) return;
      const items = focusable();
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !withinDialog.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !withinDialog.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      if (id !== null) clearTimeout(id);
      document.removeEventListener("keydown", onKey);
      unlockScroll?.();
      restoreBackground?.();
      // The dialog was opened from a card/tile button: give focus back to it. A
      // card inside its own button (#893) returns to that control, never to a
      // bare image role.
      const target = trigger?.isConnected ? trigger : null;
      if (target !== null) {
        const focusable = target.matches(FOCUSABLE)
          ? target
          : (target.closest<HTMLElement>(FOCUSABLE) ?? target);
        focusable.focus({ preventScroll: true });
      }
    };
  }, [modal, touch, onClose, open.trigger]);

  const noticeLine = notice ? (
    <p className={styles.notice} data-testid="preview-notice">
      {notice}
    </p>
  ) : null;
  const textBody = (withNotice: boolean, className: string | undefined) => (
    <div className={className}>
      <h3 className={styles.name}>{card.name}</h3>
      {card.typeLine ? <p className={styles.type}>{card.typeLine}</p> : null}
      {withNotice ? noticeLine : null}
      {card.rulesText.length > 0 ? <RulesText lines={card.rulesText} /> : null}
    </div>
  );
  const text = textBody(true, styles.text);
  // Floating previews show the printed card alone: its art already carries the
  // text. The text panel is only the fallback for a card without art.
  const art = (
    <CardImage
      src={card.imageUrl}
      alt={`${card.name}, large`}
      sizes={FULL_ART_SIZES}
      priority
      landscape={card.landscape}
      frameClassName={card.landscape ? styles.artWide : styles.art}
      frameProps={placeholder ? { style: { backgroundImage: `url("${placeholder}")` } } : undefined}
      fallback={modal ? null : text}
    />
  );
  const body = (
    <div
      ref={frame}
      className={styles.preview}
      data-testid="card-preview"
      data-mode={open.mode}
      data-art={card.imageUrl ? "true" : undefined}
      data-landscape={card.landscape ? "true" : undefined}
      aria-hidden={modal ? undefined : true}
      style={modal ? undefined : placementStyle(open.rect, open.placement)}
      onClick={modal ? contain : undefined}
    >
      {art}
      {modal ? (
        <div className={styles.panel}>
          {text}
          {actions ? (
            <div
              className={styles.actions}
              onClick={contain}
              onPointerDown={contain}
              onPointerUp={contain}
            >
              {actions}
            </div>
          ) : null}
        </div>
      ) : card.imageUrl ? (
        <>
          {/* Kept in the DOM (off screen) so the card's text stays findable. */}
          {textBody(false, styles.offscreen)}
          {noticeLine}
        </>
      ) : null}
    </div>
  );

  if (!modal)
    // One shape for both cases, so the panel is not remounted when the dim turns on.
    return (
      <>
        {peek && dimTop !== null ? (
          <div
            className={styles.dim}
            data-testid="card-preview-dim"
            aria-hidden="true"
            style={{ top: Math.max(0, dimTop) }}
          />
        ) : null}
        {body}
      </>
    );
  return (
    <div
      ref={dialogRef}
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-label={`${card.name}, large preview`}
      data-testid="card-preview-backdrop"
      onPointerDown={contain}
      onPointerUp={contain}
      onClick={(e) => {
        contain(e);
        if (!touch || ready) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
    >
      <button
        ref={closeRef}
        type="button"
        className={styles.close}
        aria-label="Close preview"
        onClick={(e) => {
          contain(e);
          onClose();
        }}
        onPointerDown={contain}
        onPointerUp={contain}
      >
        <span aria-hidden="true">×</span>
      </button>
      {body}
      <p className={styles.hint}>Tap outside or press Esc to close</p>
    </div>
  );
}

/** Beside the card, on the side with more room, kept inside the viewport. */
function placementStyle(rect: DOMRect, placement: PreviewPlacement): React.CSSProperties {
  if (placement !== "auto") return {};
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const rightRoom = vw - rect.right - GAP - MARGIN;
  const leftRoom = rect.left - GAP - MARGIN;
  const left =
    rightRoom >= WIDTH || rightRoom >= leftRoom
      ? Math.min(rect.right + GAP, vw - WIDTH - MARGIN)
      : Math.max(rect.left - GAP - WIDTH, MARGIN);
  // Anchor vertically on the card's middle; CSS max-height keeps the rest on screen.
  const centre = rect.top + rect.height / 2;
  return { left: Math.max(left, MARGIN), top: Math.max(MARGIN, Math.min(centre - 160, vh - 200)) };
}
