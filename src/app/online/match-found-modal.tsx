"use client";

/**
 * #1164: modal "Match found" ao parear (fila Casual/Ranked e sala privada),
 * antes do mulligan/setup. Mostra os dois jogadores (nome, avatar pelo card
 * back cosmético, rating no Ranked), a lenda/deck de cada lado (do oponente só
 * a lenda pública), o modo e uma contagem curta com botão para entrar. Foco
 * preso, `role="dialog"`, região viva e `inert` na mesa atrás; animação curta
 * desligada em `prefers-reduced-motion`.
 */

import { Check, Clock, Swords, User } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Seat } from "@/lib/sim/engine";
import type { RoomView } from "@/lib/sim/online";
import { cardbackAssetUrl, cardbackOption, normalizeSeatCosmetics } from "@/lib/cosmetics";
import styles from "./match-found-modal.module.css";

const DEFAULT_SECONDS = 5;
const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const otherSeat = (seat: Seat): Seat => (seat === "p1" ? "p2" : "p1");

export interface MatchFoundModalProps {
  readonly room: RoomView;
  /** Seat of this browser. */
  readonly seat: Seat;
  /** False while the opponent socket is absent; the room aborts to the queue. */
  readonly opponentConnected: boolean;
  /** Ranked ratings carried from the queue event (survives room rehydration). */
  readonly rankedRatings?: Partial<Record<Seat, number>>;
  /** Seconds before entering automatically (default 4). */
  readonly seconds?: number;
  readonly onEnter: () => void;
  readonly onOpponentLeft: () => void;
}

function modeLabel(room: RoomView): string {
  return room.mode === "ranked" ? "Ranked" : "Casual";
}

function seatDeck(room: RoomView, seat: Seat): { readonly legend: string; readonly name?: string } {
  const deck = room.seats[seat]?.deck;
  return {
    legend: deck?.legend ?? "Unknown Legend",
    ...(deck === undefined ? {} : { name: deck.name }),
  };
}

function PlayerPanel({
  room,
  seat,
  mine,
  side,
  rating,
}: {
  readonly room: RoomView;
  readonly seat: Seat;
  readonly mine: boolean;
  readonly side: "you" | "opponent";
  readonly rating: number | undefined;
}) {
  const member = room.seats[seat];
  const name = member?.name?.trim() || (mine ? "You" : "Opponent");
  const deck = seatDeck(room, seat);
  const cosmetic = normalizeSeatCosmetics(room.cosmetics?.[seat]);
  const back = cardbackOption(cosmetic.cardback);
  return (
    <article
      className={`${styles.player} ${mine ? styles.playerYou : styles.playerOpponent}`}
      data-testid={`match-found-player-${side}`}
      data-side={side}
    >
      <div className={styles.playerHead}>
        <span
          className={styles.avatar}
          role="img"
          aria-label={`${name} avatar, ${back.name} card back`}
          data-cosmetic={cosmetic.cardback}
          data-testid={`match-found-avatar-${side}`}
          style={{ backgroundImage: `url(${cardbackAssetUrl(cosmetic.cardback)})` }}
        >
          <span className={styles.avatarInitial} aria-hidden="true">
            {(name || "?").slice(0, 1).toUpperCase()}
          </span>
        </span>
        <div className={styles.playerCopy}>
          <p className={styles.playerMeta}>
            {mine ? <User aria-hidden="true" size={12} /> : null}
            {mine ? "You" : "Opponent"} · {back.name}
          </p>
          <h3 className={styles.playerName}>{name}</h3>
          {rating === undefined ? null : (
            <p className={styles.rating} data-testid={`match-found-rating-${side}`}>
              Rating <strong>{rating}</strong>
            </p>
          )}
        </div>
      </div>
      <dl className={styles.deckInfo}>
        <div className={styles.deckRow}>
          <dt className={styles.deckTerm}>Legend</dt>
          <dd className={styles.deckValue} data-testid={`match-found-legend-${side}`}>
            {deck.legend}
          </dd>
        </div>
        {mine && deck.name !== undefined ? (
          <div className={styles.deckRow}>
            <dt className={styles.deckTerm}>Deck</dt>
            <dd className={styles.deckName} data-testid="match-found-deck-you">
              {deck.name}
            </dd>
          </div>
        ) : null}
      </dl>
    </article>
  );
}

export function MatchFoundModal({
  room,
  seat,
  opponentConnected,
  rankedRatings,
  seconds = DEFAULT_SECONDS,
  onEnter,
  onOpponentLeft,
}: MatchFoundModalProps) {
  const baseId = useId();
  const titleId = `${baseId}-title`;
  const descId = `${baseId}-desc`;
  const dialogRef = useRef<HTMLElement>(null);
  const enterRef = useRef<HTMLButtonElement>(null);
  const [remaining, setRemaining] = useState(Math.max(0, Math.floor(seconds)));
  const finishedRef = useRef(false);
  const onEnterRef = useRef(onEnter);
  const onOpponentLeftRef = useRef(onOpponentLeft);
  const connectedRef = useRef(opponentConnected);

  useEffect(() => {
    onEnterRef.current = onEnter;
    onOpponentLeftRef.current = onOpponentLeft;
    connectedRef.current = opponentConnected;
  }, [onEnter, onOpponentLeft, opponentConnected]);

  const opponent = otherSeat(seat);
  const opponentName = room.seats[opponent]?.name?.trim() || "Opponent";
  const mode = modeLabel(room);
  const ratings = room.mode === "ranked" ? (rankedRatings ?? room.ratings) : undefined;

  const finish = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    if (connectedRef.current) onEnterRef.current();
    else onOpponentLeftRef.current();
  }, []);

  const enter = useCallback(() => {
    if (finishedRef.current || !connectedRef.current) return;
    finishedRef.current = true;
    onEnterRef.current();
  }, []);

  useEffect(() => {
    if (seconds <= 0) {
      finish();
      return;
    }
    const startedAt = Date.now();
    const tick = () => {
      const elapsed = Math.floor((Date.now() - startedAt) / 1000);
      const next = Math.max(0, Math.floor(seconds) - elapsed);
      setRemaining(next);
      if (next <= 0) finish();
    };
    const timer = window.setInterval(tick, 200);
    return () => window.clearInterval(timer);
  }, [seconds, finish]);

  // Focus the primary action; while the opponent reconnects, keep focus on the dialog itself.
  useEffect(() => {
    if (opponentConnected) enterRef.current?.focus({ preventScroll: true });
    else dialogRef.current?.focus({ preventScroll: true });
  }, [opponentConnected]);

  // Modal surface: the table behind is inert and hidden from AT; focus stays inside.
  useEffect(() => {
    const table = document.querySelector<HTMLElement>('[data-testid="match-table"]');
    const hadInert = table?.hasAttribute("inert") ?? false;
    const previousAriaHidden = table?.getAttribute("aria-hidden") ?? null;
    if (table !== null) {
      table.setAttribute("inert", "");
      table.setAttribute("aria-hidden", "true");
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        enter();
        return;
      }
      if (event.key !== "Tab") return;
      const root = dialogRef.current;
      if (root === null) return;
      const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (element) => !element.hasAttribute("disabled") && element.tabIndex !== -1,
      );
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !root.contains(active)) {
          event.preventDefault();
          last.focus({ preventScroll: true });
        }
      } else if (active === last || !root.contains(active)) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (table !== null) {
        if (!hadInert) table.removeAttribute("inert");
        if (previousAriaHidden === null) table.removeAttribute("aria-hidden");
        else table.setAttribute("aria-hidden", previousAriaHidden);
        const primary = table.querySelector<HTMLElement>(
          '[data-testid="battlefield-pick"] button, [data-testid="battlefield-pick"] [role="button"], [data-testid="match-table"] button:not([disabled])',
        );
        if (primary !== null) primary.focus({ preventScroll: true });
        else table.focus({ preventScroll: true });
      }
    };
  }, [enter]);

  if (typeof document === "undefined") return null;

  const layer = (
    <div
      className={styles.layer}
      data-testid="match-found-layer"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) event.preventDefault();
      }}
    >
      <section
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        data-testid="match-found-dialog"
        data-mode={room.mode}
      >
        <header className={styles.head}>
          <div className={styles.headCopy}>
            <p className={styles.kicker}>Online match</p>
            <h2 id={titleId} className={styles.title} data-testid="match-found-title">
              Match found
            </h2>
            <p id={descId} className={styles.description}>
              {mode} match against <strong>{opponentName}</strong>.
            </p>
          </div>
          <span
            className={`${styles.modeChip} ${room.mode === "ranked" ? styles.modeChipRanked : ""}`}
            data-testid="match-found-mode"
          >
            {room.mode === "ranked" ? <Swords aria-hidden="true" size={13} /> : null}
            {mode}
          </span>
        </header>
        <p
          className={styles.srOnly}
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-testid="match-found-announcement"
        >
          Match found. {mode} match against {opponentName}. Entering in{" "}
          {Math.max(0, Math.floor(seconds))} seconds.
        </p>
        <div className={styles.players}>
          <PlayerPanel room={room} seat={seat} mine side="you" rating={ratings?.[seat]} />
          <span className={styles.vs} aria-hidden="true">
            VS
          </span>
          <PlayerPanel
            room={room}
            seat={opponent}
            mine={false}
            side="opponent"
            rating={ratings?.[opponent]}
          />
        </div>
        <footer className={styles.footer}>
          <div className={styles.statusCol}>
            <span
              className={styles.countdown}
              role="timer"
              aria-label={`Entering in ${remaining} seconds`}
              data-testid="match-found-countdown"
            >
              <Clock aria-hidden="true" size={14} />
              Entering in <strong>{remaining}s</strong>
            </span>
            {opponentConnected ? (
              <p className={styles.hint}>Press Enter match to start setup now.</p>
            ) : (
              <p
                className={styles.opponentAway}
                role="status"
                data-testid="match-found-opponent-status"
              >
                Opponent disconnected. Waiting for them to reconnect…
              </p>
            )}
          </div>
          <button
            type="button"
            className={styles.primary}
            data-testid="match-found-enter"
            ref={enterRef}
            disabled={!opponentConnected || remaining <= 0}
            onClick={enter}
          >
            <Check aria-hidden="true" size={16} />
            Enter match
          </button>
        </footer>
      </section>
    </div>
  );
  return createPortal(layer, document.body);
}
