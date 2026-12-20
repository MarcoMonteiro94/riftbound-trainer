"use client";

/**
 * Painel e barra compacta da fila (Casual/Ranked) do hub: status em região
 * viva própria, timer `role="timer"` fora dela, deck escolhido, Hide/Show,
 * Cancel search neutro e reconexão pausada com Try again.
 */

import { Clock, RefreshCw, Search, WifiOff } from "lucide-react";
import type { RefObject } from "react";
import { DeckArt, DeckBadge } from "./online-deck-picker";
import { deckMeta, type OnlineDeckOption } from "./online-decks";
import type { MatchMode } from "./match-mode-choice";
import styles from "./online.module.css";

export interface QueueViewState {
  readonly kind: MatchMode;
  readonly deck: OnlineDeckOption | undefined;
  readonly elapsedSeconds: number;
  readonly hidden: boolean;
  readonly paused: boolean;
  readonly cancelling: boolean;
  /** Own ranked rating from the server's waiting event (never invented). */
  readonly rating?: number;
  /** Queue position from the server's waiting event. */
  readonly position?: number;
}

/** Static copy, not a calculation; rating/position come only from the server's waiting event. */
export function queueEstimate(kind: MatchMode, rating?: number, position?: number): string {
  if (kind === "casual") return "Usually under a minute.";
  const near = rating === undefined ? "Near your rating" : `Near Rating ${rating}`;
  const positionText = position === undefined ? "" : `Position ${position} · `;
  return `${positionText}${near} · Usually under 2 min.`;
}

export function formatElapsed(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

function modeLabel(kind: MatchMode): string {
  return kind === "ranked" ? "Ranked" : "Casual";
}

function timerLabel(view: QueueViewState): string {
  const elapsed = formatElapsed(view.elapsedSeconds);
  return `Elapsed ${elapsed}${view.paused ? ", paused" : ""}`;
}

export interface QueueDeckRowProps {
  readonly deck: OnlineDeckOption | undefined;
  readonly eyebrow?: string;
}

export function QueueDeckRow({ deck, eyebrow = "Your deck" }: QueueDeckRowProps) {
  if (deck === undefined) return null;
  return (
    <div className={styles.queueDeck}>
      <DeckArt option={deck} size="small" />
      <span className={styles.queueDeckText}>
        <span className={styles.eyebrow}>{eyebrow}</span>
        <span className={styles.queueDeckName}>{deck.name}</span>
        <span className={styles.deckMeta}>{deckMeta(deck)}</span>
      </span>
      <DeckBadge legal={deck.isLegal} />
    </div>
  );
}

export interface QueuePanelProps {
  readonly view: QueueViewState;
  readonly onHide: () => void;
  readonly onCancel: () => void;
  readonly onRetry: () => void;
  readonly cancelRef?: RefObject<HTMLButtonElement | null>;
  readonly hideRef?: RefObject<HTMLButtonElement | null>;
  readonly retryRef?: RefObject<HTMLButtonElement | null>;
}

export function QueuePanel({
  view,
  onHide,
  onCancel,
  onRetry,
  cancelRef,
  hideRef,
  retryRef,
}: QueuePanelProps) {
  const label = modeLabel(view.kind);
  const title = `Searching for a ${label} opponent…`;
  const paused = view.paused;
  return (
    <>
      {paused ? (
        <p
          className={styles.banner}
          role="status"
          aria-live="polite"
          data-testid="reconnect-banner"
        >
          <WifiOff aria-hidden="true" size={14} />
          <span>Connection lost. Reconnecting… Your search is paused.</span>
        </p>
      ) : null}
      <div className={styles.queue} data-queue-kind={view.kind} data-testid="queue-panel">
        <div className={styles.queueHead}>
          <span className={styles.queuePulse} aria-hidden="true">
            <Search size={18} strokeWidth={1.8} />
          </span>
          <div className={styles.queueStatus}>
            {paused ? (
              <p className={styles.queueTitle} data-testid="queue-status">
                {title}
              </p>
            ) : (
              <p
                className={styles.queueTitle}
                role="status"
                aria-live="polite"
                aria-atomic="true"
                data-testid="queue-status"
              >
                {title}
              </p>
            )}
            <p className={styles.queueSub}>
              {paused
                ? "Paused while we reconnect."
                : queueEstimate(view.kind, view.rating, view.position)}{" "}
              <span className={`${styles.chip} ${view.kind === "ranked" ? styles.chipGold : ""}`}>
                {label}
              </span>
            </p>
          </div>
          <div
            className={styles.queueTimer}
            role="timer"
            aria-label={timerLabel(view)}
            data-paused={paused ? "true" : "false"}
            data-testid="queue-timer"
          >
            <span className={styles.timerLabel}>{paused ? "Paused" : "Elapsed"}</span>
            <strong className={styles.timerValue} data-elapsed>
              {formatElapsed(view.elapsedSeconds)}
            </strong>
          </div>
        </div>
        <QueueDeckRow deck={view.deck} />
        <div className={styles.queueActions}>
          {paused ? (
            <button
              type="button"
              className={styles.secondary}
              data-testid="queue-retry"
              ref={retryRef}
              onClick={onRetry}
            >
              <RefreshCw aria-hidden="true" size={15} />
              Try again
            </button>
          ) : null}
          <button
            type="button"
            className={styles.secondary}
            data-testid="queue-hide"
            ref={hideRef}
            disabled={view.cancelling}
            onClick={onHide}
          >
            Hide
          </button>
          <button
            type="button"
            className={styles.secondary}
            data-testid="queue-cancel"
            ref={cancelRef}
            disabled={view.cancelling}
            onClick={onCancel}
          >
            {view.cancelling ? "Cancelling…" : "Cancel search"}
          </button>
        </div>
        <p className={styles.hint}>Cancel search to change your deck or mode.</p>
      </div>
    </>
  );
}

export interface QueueBarProps {
  readonly view: QueueViewState;
  readonly onShow: () => void;
  readonly onCancel: () => void;
  readonly onRetry: () => void;
  readonly showRef?: RefObject<HTMLButtonElement | null>;
  readonly cancelRef?: RefObject<HTMLButtonElement | null>;
  readonly retryRef?: RefObject<HTMLButtonElement | null>;
}

export function QueueBar({
  view,
  onShow,
  onCancel,
  onRetry,
  showRef,
  cancelRef,
  retryRef,
}: QueueBarProps) {
  const label = modeLabel(view.kind);
  const meta =
    view.kind === "ranked"
      ? view.rating === undefined
        ? "Ranked · Near your rating"
        : `Ranked · Near Rating ${view.rating}`
      : "Casual · No rating";
  return (
    <div className={styles.queueBar} data-testid="queue-bar">
      <span className={styles.queueBarIcon} aria-hidden="true">
        <Search size={16} strokeWidth={1.8} />
      </span>
      <div className={styles.queueBarInfo}>
        <p
          className={styles.queueBarTitle}
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-testid="queue-status"
        >
          {`Searching for a ${label} opponent…`}
        </p>
        <p className={styles.queueBarSub}>
          {meta}
          {view.paused ? " · Paused while we reconnect" : ""}
        </p>
      </div>
      <span
        className={styles.queueBarTimer}
        role="timer"
        aria-label={timerLabel(view)}
        data-paused={view.paused ? "true" : "false"}
        data-testid="queue-timer"
      >
        <Clock aria-hidden="true" size={13} />
        <span data-elapsed>{formatElapsed(view.elapsedSeconds)}</span>
      </span>
      <div className={styles.queueBarActions}>
        <button
          type="button"
          className={styles.secondary}
          data-testid="queue-show"
          ref={showRef}
          disabled={view.cancelling}
          onClick={onShow}
        >
          Show
        </button>
        {view.paused ? (
          <button
            type="button"
            className={styles.secondary}
            data-testid="queue-retry"
            ref={retryRef}
            onClick={onRetry}
          >
            <RefreshCw aria-hidden="true" size={15} />
            Try again
          </button>
        ) : null}
        <button
          type="button"
          className={styles.secondary}
          data-testid="queue-cancel"
          ref={cancelRef}
          disabled={view.cancelling}
          onClick={onCancel}
        >
          {view.cancelling ? "Cancelling…" : "Cancel search"}
        </button>
      </div>
    </div>
  );
}
