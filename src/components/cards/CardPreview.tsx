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

interface Open {
  readonly mode: "hover" | "touch" | "dialog";
  readonly rect: DOMRect;
}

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
  const arm = (mode: Open["mode"], target: HTMLElement, ms: number) => {
    clear();
    timer.current = setTimeout(() => {
      timer.current = null;
      if (mode === "touch") swallowClick.current = true;
      setOpen({ mode, rect: target.getBoundingClientRect() });
    }, ms);
  };
  const openDialog = (target: HTMLElement) => {
    clear();
    setOpen({ mode: "dialog", rect: target.getBoundingClientRect() });
  };

  const bind: CardPreviewBind = {
    onPointerEnter: (e) => {
      if (card === null || e.pointerType === "touch") return;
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
          <PreviewLayer card={card} open={open} actions={options.actions} onClose={close} />,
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
  onClose,
}: {
  readonly card: PreviewCard;
  readonly open: Open;
  readonly actions?: ReactNode;
  readonly onClose: () => void;
}) {
  const modal = open.mode !== "hover";
  const touch = open.mode === "touch";
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (modal || frame.current === null) return;
    const element = frame.current;
    const fit = () => {
      const desiredTop = open.rect.top + open.rect.height / 2 - 160;
      element.style.top = `${Math.max(
        MARGIN,
        Math.min(desiredTop, window.innerHeight - element.getBoundingClientRect().height - MARGIN),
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
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      if (id !== null) clearTimeout(id);
      document.removeEventListener("keydown", onKey);
    };
  }, [modal, touch, onClose]);

  const body = (
    <div
      ref={frame}
      className={styles.preview}
      data-testid="card-preview"
      data-mode={open.mode}
      aria-hidden={modal ? undefined : true}
      style={modal ? undefined : placement(open.rect)}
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
    >
      {body}
      <p className={styles.hint}>Tap anywhere to close</p>
    </div>
  );
}

/** Beside the card, on the side with more room, kept inside the viewport. */
function placement(rect: DOMRect): React.CSSProperties {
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
