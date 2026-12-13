"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { PlayLocation } from "@/lib/sim/engine";
import type { CardView } from "@/lib/sim/client";
import styles from "./play.module.css";

export interface PlayInteraction {
  selected: string | null;
  reason(id: string): string | null;
  /** Toggles the selection (tap). */
  select(id: string): void;
  /** Selects without toggling (drag start). */
  choose(id: string): void;
  cancel(): void;
  canPlayAt(location: PlayLocation): boolean;
  play(location?: PlayLocation): void;
}
/**
 * One line over the hand naming why cards can't be played: hand cards are too
 * narrow on phones for a reason under each one (it stays in each card's
 * tooltip and accessible description).
 */
export function UnplayableSummary({ cards }: { cards: readonly CardView[] }) {
  const play = useContext(PlayContext);
  if (!play) return null;
  const counts = new Map<string, number>();
  for (const card of cards) {
    const reason = card.hidden ? null : play.reason(card.id);
    if (reason) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  if (counts.size === 0) return null;
  const parts = [...counts].map(([reason, n]) => `${reason} (${n})`);
  return <p className={styles.summary}>Can&apos;t play: {parts.join(" · ")}</p>;
}

export const PlayContext = createContext<PlayInteraction | null>(null);

export function HandCard({ card, children }: { card: CardView; children: ReactNode }) {
  const play = useContext(PlayContext);
  if (!play || card.hidden) return children;
  const reason = play.reason(card.id);
  return (
    <div className={styles.handCard}>
      <button
        type="button"
        aria-label={`Select ${card.label}`}
        aria-pressed={play.selected === card.id}
        aria-describedby={reason ? `unplayable-${card.id}` : undefined}
        disabled={reason !== null}
        title={reason ?? card.label}
        className={styles.cardButton}
        draggable={reason === null}
        onClick={() => play.select(card.id)}
        onDragStart={(event) => {
          event.dataTransfer.setData("application/x-riftbound-card", card.id);
          event.dataTransfer.effectAllowed = "move";
          play.choose(card.id);
        }}
        onDragEnd={play.cancel}
      >
        {children}
      </button>
      {reason ? (
        <span className={styles.srOnly} id={`unplayable-${card.id}`}>
          {reason}
        </span>
      ) : null}
    </div>
  );
}

/** An overlay keeps the entire legal zone a tap/drop target with a native keyboard button. */
export function PlayDestination({ location, label }: { location: PlayLocation; label: string }) {
  const play = useContext(PlayContext);
  if (!play?.canPlayAt(location)) return null;
  return (
    <button
      type="button"
      className={styles.destination}
      aria-label={`Play here: ${label}`}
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
      <span>Play here</span>
    </button>
  );
}
