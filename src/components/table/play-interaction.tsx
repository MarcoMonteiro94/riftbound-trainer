"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { PlayLocation } from "@/lib/sim/engine";
import type { CardView } from "@/lib/sim/client";
import { CardControlContext } from "./card-control";
import styles from "./play.module.css";

export interface PlayInteraction {
  selected: string | null;
  reason(id: string): string | null;
  /** Toggles the selection (tap). */
  select(id: string): void;
  /** Opens the detail surface explaining why a card cannot be played now. */
  explain(id: string): void;
  /** Selects without toggling (drag start). */
  choose(id: string): void;
  cancel(): void;
  canPlayAt(location: PlayLocation): boolean;
  /** What a destination on the table says: "Move here" while a Move destination is chosen. */
  playLabel?: "Move here";
  play(location?: PlayLocation): void;
  /** Auto-pay a card straight away when its destination is unambiguous. */
  autoPay?(id: string): void;
  /** The card can be hidden but not played now (#605): its badge says Hide, with no auto-pay. */
  hideOnly?(id: string): boolean;
  /** A battlefield the selected card can be hidden at, while the player is choosing where to hide. */
  canHideAt?(battlefieldId: string): boolean;
  hideAt?(battlefieldId: string): void;
  /** The board card has a legal Equip activation now (818). */
  canEquip(id: string): boolean;
}
export const PlayContext = createContext<PlayInteraction | null>(null);

/** Why the card inside a `HandCard` cannot be played now, for its preview. */
export const UnplayableReasonContext = createContext<string | null>(null);

/** A card the viewer may play: from the hand or the Champion Zone (108.3.d). */
export function HandCard({
  card,
  size = "hand",
  className,
  children,
}: {
  card: CardView;
  size?: "board" | "hand";
  className?: string;
  children: ReactNode;
}) {
  const play = useContext(PlayContext);
  if (!play || card.hidden) return children;
  const reason = play.reason(card.id);
  const hideOnly = reason === null && play.hideOnly?.(card.id) === true;
  return (
    <div
      className={`${styles.handCard} ${size === "board" ? styles.boardCard : ""} ${className ?? ""}`}
      data-selected={play.selected === card.id ? "true" : undefined}
    >
      <CardControlContext.Provider value={true}>
        <button
          type="button"
          aria-label={`Select ${card.label}, ${reason === null ? "playable" : "unplayable"}`}
          aria-pressed={play.selected === card.id}
          aria-disabled={reason !== null || undefined}
          aria-describedby={reason ? `unplayable-${card.id}` : undefined}
          title={reason ?? card.label}
          className={styles.cardButton}
          data-playable={reason === null ? "true" : "false"}
          draggable={reason === null}
          onClick={() => (reason === null ? play.select(card.id) : play.explain(card.id))}
          onFocus={(event) => {
            if (reason !== null && event.target === event.currentTarget) play.explain(card.id);
          }}
          onDragStart={(event) => {
            event.dataTransfer.setData("application/x-riftbound-card", card.id);
            event.dataTransfer.effectAllowed = "move";
            play.choose(card.id);
          }}
          onDragEnd={play.cancel}
        >
          <UnplayableReasonContext.Provider value={reason}>
            {children}
          </UnplayableReasonContext.Provider>
        </button>
      </CardControlContext.Provider>
      {reason === null ? (
        <>
          <span className={styles.playBadge} aria-hidden="true" data-testid="play-badge">
            {hideOnly ? "Hide" : "Play"}
          </span>
          {play.autoPay && !hideOnly ? (
            <button
              type="button"
              className={styles.autoPay}
              aria-label={`Auto pay for ${card.name}`}
              title="Auto pay"
              data-testid="auto-pay"
              onClick={() => play.autoPay!(card.id)}
            >
              <span className={styles.autoPayIcon} aria-hidden="true">
                <svg
                  viewBox="0 0 24 24"
                  width="14"
                  height="14"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <circle cx="8" cy="8" r="6" />
                  <path d="M18.09 10.37A6 6 0 1 1 10.34 18" />
                  <path d="M7 6h1v4" />
                  <path d="m16.71 13.88.7.71-2.82 2.82" />
                </svg>
              </span>
              <span className={styles.autoPayText} aria-hidden="true">
                Auto pay
              </span>
            </button>
          ) : null}
        </>
      ) : (
        <span className={styles.srOnly} id={`unplayable-${card.id}`}>
          {reason}
        </span>
      )}
    </div>
  );
}

/** An overlay keeps the entire legal zone a tap/drop target with a native keyboard button. */
export function PlayDestination({ location, label }: { location: PlayLocation; label: string }) {
  const play = useContext(PlayContext);
  if (!play?.canPlayAt(location)) return null;
  const text = play.playLabel ?? "Play here";
  return (
    <div className={styles.playDestination} data-play>
      <button
        type="button"
        className={styles.playHere}
        aria-label={`${text}: ${label}`}
        onClick={() => play.play(location)}
        onDragOver={(event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
        }}
        onDrop={(event) => {
          event.preventDefault();
          if (event.dataTransfer.getData("application/x-riftbound-card") === play.selected)
            play.play(location);
        }}
      >
        <span data-action-avoid>{text}</span>
      </button>
    </div>
  );
}

/** Where to hide the selected [Hidden] card: a battlefield the player controls with room in its Facedown Zone. */
export function HideDestination({
  battlefieldId,
  label,
}: {
  battlefieldId: string;
  label: string;
}) {
  const play = useContext(PlayContext);
  if (!play?.canHideAt?.(battlefieldId)) return null;
  return (
    <button
      type="button"
      className={styles.destination}
      aria-label={`Hide here: ${label}`}
      onClick={() => play.hideAt?.(battlefieldId)}
    >
      <span data-action-avoid>Hide here</span>
    </button>
  );
}
