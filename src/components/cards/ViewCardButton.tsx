"use client";

import type { ReactNode } from "react";
import { useCardPreview, type PreviewCard } from "./CardPreview";
import styles from "./view-card.module.css";

export interface ViewCardButtonProps {
  /**
   * The card to open; null (hidden, Facedown or unknown) gives no button: the
   * eye is left out, and children, when given, show as they are.
   */
  readonly card: PreviewCard | null;
  /** Extra class, e.g. to pin the eye to a corner of the art it sits on. */
  readonly className?: string;
  /**
   * What the button shows: the eye by default; a thumbnail or a name turns the
   * whole of it into the View action (Legend and Champion in the setup, the
   * card asking a decision).
   */
  readonly children?: ReactNode;
}

/** The eye of the View action, as in the card action popover. */
export function EyeIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

/**
 * #725: the View action of any visible card. A click, a tap or Enter opens the
 * large preview as a dialog (Esc, the ✕ or a tap outside closes it). It is its
 * own button, so it never takes the click that plays, selects or picks the card
 * it sits on.
 */
export function ViewCardButton({ card, className, children }: ViewCardButtonProps) {
  const { bind, portal } = useCardPreview(card, { clickToOpen: true, hover: false });
  if (card === null) return children === undefined ? null : <>{children}</>;
  const plain = children === undefined;
  return (
    <>
      <button
        type="button"
        className={`${plain ? styles.eye : styles.wrap} ${className ?? ""}`}
        aria-haspopup="dialog"
        aria-label={`View ${card.name}`}
        title={`View ${card.name}`}
        data-view-card=""
        {...bind}
      >
        {plain ? <EyeIcon /> : children}
      </button>
      {portal}
    </>
  );
}
