"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { CardView } from "@/lib/sim/client";
import { CardImage } from "@/components/cards";
import styles from "./pile.module.css";

export type PileKind = "rune-deck" | "main-deck" | "trash" | "banishment";

const cards = (count: number) => `${count} ${count === 1 ? "card" : "cards"}`;

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** "Opponent: Trash, 3 cards": the pile's accessible name. */
export function pileLabel(owner: string, zone: string, count: number) {
  return `${owner}: ${zone}, ${cards(count)}`;
}

/** The top card face up, or its text tile when it has no art. */
export function PileTop({ card }: { readonly card: CardView }) {
  const tile = <span className={styles.tile}>{card.hidden ? "" : card.name}</span>;
  if (card.hidden || card.facedown) return <span className={styles.back} />;
  return (
    <CardImage src={card.imageUrl} sizes="128px" frameClassName={styles.art} fallback={tile} />
  );
}

/**
 * What a pile looks like: a stack of cards with a dark count chip and, on
 * hover or focus, its zone name and count. `face` is the top card shown face up;
 * without one the pile shows card backs, and an empty pile a dashed slot with its chip.
 */
function PileBody({
  zone,
  count,
  face,
}: {
  readonly zone: string;
  readonly count: number;
  readonly face?: ReactNode;
}) {
  return (
    <>
      <span className={styles.stack} aria-hidden="true">
        {count > 0 ? (face ?? <span className={styles.back} />) : null}
      </span>
      <b className={styles.chip} aria-hidden="true" data-testid="pile-count">
        {count}
      </b>
      <span className={styles.tip} role="tooltip">
        {zone} · {cards(count)}
      </span>
    </>
  );
}

interface PileProps {
  readonly kind: PileKind;
  readonly owner: string;
  readonly zone: string;
  readonly count: number;
  readonly face?: ReactNode;
  /** The opponent's pile: its art faces them, its tooltip opens downward. */
  readonly flipped?: boolean;
}

/** A pile you can read but not open: Rune Deck, Main Deck, Banishment. */
export function Pile({ kind, owner, zone, count, face, flipped = false }: PileProps) {
  return (
    <div
      role="img"
      tabIndex={0}
      aria-label={pileLabel(owner, zone, count)}
      className={styles.pile}
      data-pile={kind}
      data-empty={count === 0 || undefined}
      data-flipped={flipped || undefined}
    >
      <PileBody zone={zone} count={count} face={face} />
    </div>
  );
}

/** A pile that opens its list: the Trash, or a Main Deck revealed in hot-seat. */
export function RevealPile({
  kind,
  owner,
  zone,
  count,
  face,
  flipped = false,
  hint,
  area,
  children,
}: PileProps & {
  /** Appended to the accessible name: what opening it shows. */
  readonly hint: string;
  readonly area?: string;
  readonly children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const label = pileLabel(owner, zone, count);
  const openViewer = () => {
    openerRef.current = triggerRef.current;
    setOpen(true);
  };
  const closeViewer = () => setOpen(false);

  // The viewer is a modal at the very top of the page: the whole app behind it
  // (board, header, markers, rail, toasts, Help/Setup) becomes inert and
  // aria-hidden while it is open. Focus stays inside and returns to the pile on
  // close (or when the card preview opened from inside it closes).
  useEffect(() => {
    if (!open) return;
    const backdrop = backdropRef.current;
    const changed: Array<{
      readonly element: HTMLElement;
      readonly hadInert: boolean;
      readonly previousAriaHidden: string | null;
    }> = [];
    for (const child of Array.from(document.body.children)) {
      if (!(child instanceof HTMLElement)) continue;
      if (child === backdrop || child.hasAttribute("data-pile-viewer-portal")) continue;
      changed.push({
        element: child,
        hadInert: child.hasAttribute("inert"),
        previousAriaHidden: child.getAttribute("aria-hidden"),
      });
      child.inert = true;
      child.setAttribute("inert", "");
      child.setAttribute("aria-hidden", "true");
    }
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      // A card preview opened from the list is a nested dialog: let it handle
      // Escape/Tab first and come back to this viewer when it closes.
      if (document.querySelector('[data-testid="card-preview-backdrop"]') !== null) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (dialog === null) return;
      const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (element) => element.tabIndex !== -1 && !element.closest("[inert]"),
      );
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      const index = items.indexOf(active as HTMLElement);
      if (index === -1) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus({ preventScroll: true });
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    };
    document.addEventListener("keydown", onKey, true);
    const opener = openerRef.current;
    return () => {
      document.removeEventListener("keydown", onKey, true);
      for (const { element, hadInert, previousAriaHidden } of changed) {
        if (!hadInert) {
          element.inert = false;
          element.removeAttribute("inert");
        }
        if (previousAriaHidden === null) element.removeAttribute("aria-hidden");
        else element.setAttribute("aria-hidden", previousAriaHidden);
      }
      openerRef.current = null;
      if (opener !== null && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  return (
    <div className={styles.reveal} data-area={area} data-flipped={flipped || undefined}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={`${label}. ${hint}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={styles.pile}
        data-pile={kind}
        data-empty={count === 0 || undefined}
        data-flipped={flipped || undefined}
        onClick={openViewer}
      >
        <PileBody zone={zone} count={count} face={face} />
      </button>
      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={backdropRef}
              className={styles.viewerBackdrop}
              data-pile-viewer-portal
              data-pile-kind={kind}
              data-testid="pile-viewer-backdrop"
              onPointerDown={(event) => {
                if (event.target === event.currentTarget) closeViewer();
              }}
            >
              <div
                ref={dialogRef}
                className={styles.viewer}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                data-testid="pile-viewer"
                data-pile-kind={kind}
                tabIndex={-1}
              >
                <div className={styles.viewerHead}>
                  <div className={styles.viewerHeadText}>
                    <p className={styles.viewerOwner}>{owner}</p>
                    <h2 id={titleId} className={styles.viewerTitle}>
                      {zone} · {cards(count)}
                    </h2>
                  </div>
                  <button
                    ref={closeRef}
                    type="button"
                    className={styles.viewerClose}
                    aria-label={`Close ${zone}`}
                    onClick={closeViewer}
                  >
                    Close
                  </button>
                </div>
                <div className={styles.viewerBody} data-pile-viewer-body>
                  {children}
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
