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

export type PreviewPlacement = "auto" | "center" | "hand";

interface Open {
  readonly mode: "hover" | "touch" | "dialog";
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
  readonly onPointerUp: () => void;
  readonly onPointerCancel: () => void;
  readonly onContextMenu: (e: MouseEvent<HTMLElement>) => void;
  readonly onClickCapture: (e: MouseEvent<HTMLElement>) => void;
  readonly onClick: (e: MouseEvent<HTMLElement>) => void;
}

export interface CardPreviewOptions {
  /** Click or keyboard activation opens the preview as a dialog (catalog tiles). */
  readonly clickToOpen?: boolean;
  /** Dialog-only actions under the rules text (e.g. "Add to deck…"). */
  readonly actions?: ReactNode;
  /** Shown beside the card, e.g. why an unplayable hand card cannot be played now. */
  readonly notice?: string | null;
  /** Hover opens the floating panel (default true; off for an explicit "View card" button). */
  readonly hover?: boolean;
  /** Where the hover panel floats: beside the trigger, over the field center or by the hand. */
  readonly placement?: PreviewPlacement;
}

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
  const placement = options.placement ?? "auto";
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
      arm("hover", e.currentTarget, HOVER_DELAY_MS);
    },
    onPointerLeave: (e) => {
      if (e.pointerType === "touch") return;
      setOpen((current) => (current?.mode === "hover" ? null : current));
      clear();
    },
    onPointerDown: (e) => {
      swallowClick.current = false;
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
    onPointerUp: clear,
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
      if (card === null || !options.clickToOpen) return;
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
const WIDTH = 288;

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
  const modal = open.mode !== "hover";
  const touch = open.mode === "touch";
  const frame = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (modal || frame.current === null) return;
    const element = frame.current;
    const fit = () => {
      const box = element.getBoundingClientRect();
      if (open.placement !== "auto") {
        const field = document
          .querySelector<HTMLElement>('[data-area="field"]')
          ?.getBoundingClientRect();
        if (field) {
          let left: number;
          let top: number;
          if (open.placement === "center") {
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
    fit();
    // Art fallback and text wrapping can change the panel's height after it opens.
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    observer?.observe(element);
    window.addEventListener("resize", fit);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [open, modal, touch]);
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
      // The dialog was opened from a card/tile button: give focus back to it.
      const target = trigger?.isConnected ? trigger : null;
      if (target !== null) {
        target.focus({ preventScroll: true });
      }
    };
  }, [modal, touch, onClose, open.trigger]);

  const body = (
    <div
      ref={frame}
      className={styles.preview}
      data-testid="card-preview"
      data-mode={open.mode}
      aria-hidden={modal ? undefined : true}
      style={modal ? undefined : placementStyle(open.rect, open.placement)}
    >
      <CardImage
        src={card.imageUrl}
        alt={`${card.name}, large`}
        sizes={`${WIDTH}px`}
        landscape={card.landscape}
        frameClassName={card.landscape ? styles.artWide : styles.art}
      />
      <div className={styles.text}>
        <h3 className={styles.name}>{card.name}</h3>
        {card.typeLine ? <p className={styles.type}>{card.typeLine}</p> : null}
        {notice ? (
          <p className={styles.notice} data-testid="preview-notice">
            {notice}
          </p>
        ) : null}
        {card.rulesText.length > 0 ? <RulesText lines={card.rulesText} /> : null}
      </div>
      {modal && actions ? (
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
  );

  if (!modal) return body;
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
      <p className={styles.hint}>Tap anywhere or press Esc to close</p>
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
