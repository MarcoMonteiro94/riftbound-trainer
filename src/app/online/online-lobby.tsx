"use client";

/**
 * Lobby da sala online (F7 I4/I5): código, link de convite, assentos,
 * presença e Ready. Slots estáveis (`slots`) deixam I6–I9 plugar avisos,
 * links e controles sem editar este arquivo.
 */

import Link from "next/link";
import type { ReactNode } from "react";
import type { Seat } from "@/lib/sim/engine";
import type { DeckChoice, RoomView, SeatView } from "@/lib/sim/online";
import type { ConnectionStatus } from "@/lib/sim/online/connection";
import { CopyInviteButton } from "./copy-invite-button";
import { LobbySeat } from "./lobby-seat";
import styles from "./online.module.css";

const DEFAULT_STARTERS: Readonly<Record<Seat, string>> = {
  p1: "Annie – Dark Child",
  p2: "Garen – Might of Demacia",
};

/** One deck the lobby can submit as `DeckChoice` (starters and saved decks). */
export interface OnlineDeckOption {
  readonly kind: "starter" | "saved";
  readonly id: string;
  readonly name: string;
  readonly legend: string;
  readonly isLegal: boolean;
}

export interface OnlineDeckError {
  readonly message: string;
  readonly issues: readonly { readonly code: string; readonly message: string }[];
}

export function deckOptionKey(option: Pick<OnlineDeckOption, "kind" | "id">): string {
  return `${option.kind}:${option.id}`;
}

export function deckChoiceOf(option: OnlineDeckOption): DeckChoice {
  if (option.kind === "starter") {
    return { kind: "starter", id: option.id === "garen" ? "garen" : "annie" };
  }
  return { kind: "saved", id: option.id };
}

export function defaultDeckOptionKey(seat: Seat): string {
  return seat === "p1" ? "starter:annie" : "starter:garen";
}

const otherSeat = (seat: Seat): Seat => (seat === "p1" ? "p2" : "p1");

function seatSummary(member: SeatView | undefined): string {
  if (member === undefined) return "Empty";
  return `${member.name} · ${member.connected ? "Connected" : "Disconnected"} · ${member.ready ? "Ready" : "Not ready"}`;
}

export interface OnlineLobbySlots {
  readonly header?: ReactNode;
  readonly notices?: ReactNode;
  readonly ready?: ReactNode;
  readonly footer?: ReactNode;
}

export interface OnlineLobbyProps {
  readonly room: RoomView;
  readonly seat: Seat;
  readonly connection: ConnectionStatus;
  readonly decks?: readonly OnlineDeckOption[];
  readonly selectedDeck?: string;
  readonly deckError?: OnlineDeckError | null;
  readonly error?: string | null;
  readonly inviteUrl?: string;
  readonly slots?: OnlineLobbySlots;
  readonly onSelectDeck?: (option: OnlineDeckOption) => void;
  readonly onReady: (ready: boolean) => void;
  readonly onLeaveRoom: () => void;
}

export function OnlineLobby({
  room,
  seat,
  connection,
  decks = [],
  selectedDeck,
  deckError = null,
  error = null,
  inviteUrl,
  slots,
  onSelectDeck,
  onReady,
  onLeaveRoom,
}: OnlineLobbyProps) {
  const opponent = otherSeat(seat);
  const self = room.seats[seat];
  const them = room.seats[opponent];
  const selfReady = self?.ready === true;
  const opponentReady = them?.ready === true;
  const opponentName = them?.name ?? "Opponent";
  const selected = decks.find((option) => deckOptionKey(option) === selectedDeck);
  const selectedLabel =
    selected === undefined
      ? (self?.deck?.name ?? DEFAULT_STARTERS[seat])
      : `${selected.name} · ${selected.legend === selected.name ? selected.name : selected.legend}`;
  const deckBlocked = deckError !== null || selected?.isLegal === false;
  const url =
    inviteUrl ??
    (typeof window === "undefined" ? "" : `${window.location.origin}/online/room/${room.code}`);
  const status = (() => {
    if (connection !== "connected") {
      return connection === "reconnecting"
        ? "Reconnecting…"
        : connection === "connecting"
          ? "Connecting…"
          : "Offline";
    }
    if (them === undefined) return "Waiting for an opponent to join. Share the invite link.";
    if (selfReady && opponentReady) return "Starting match…";
    if (selfReady) return `You're ready. Waiting for ${opponentName} to get ready…`;
    if (opponentReady) return `${opponentName} is ready. Press Ready to start.`;
    return "Your opponent is here. Press Ready to start.";
  })();

  return (
    <main className={styles.lobby} data-testid="online-lobby">
      <header className={styles.lobbyHead}>
        <p className={styles.kicker}>Online lobby</p>
        <h1 className={styles.heading}>Room</h1>
        <div className={styles.roomCodeRow}>
          <span className={styles.label}>Room code</span>
          <strong className={styles.roomCode} data-testid="online-room-code">
            {room.code}
          </strong>
        </div>
        <p className={styles.seatMeta} data-testid="online-lobby-source">
          Room {room.code}
          {room.seed !== undefined ? ` · Seed ${room.seed}` : ""}
        </p>
        <CopyInviteButton url={url} />
        {slots?.header}
      </header>

      {connection !== "connected" ? (
        <p
          className={styles.banner}
          role="status"
          data-testid="online-connection-banner"
          data-connection={connection}
        >
          {connection === "reconnecting"
            ? "Reconnecting…"
            : connection === "connecting"
              ? "Connecting…"
              : "Offline"}
        </p>
      ) : null}
      {error !== null ? (
        <p className={styles.error} role="alert" data-testid="online-lobby-error">
          {error}
        </p>
      ) : null}
      {deckError !== null ? (
        <div className={styles.error} role="alert" data-testid="online-deck-error">
          <p className={styles.deckErrorText}>{deckError.message}</p>
          {deckError.issues.length > 0 ? (
            <ul className={styles.deckIssues}>
              {deckError.issues.map((issue) => (
                <li key={`${issue.code}:${issue.message}`}>{issue.message}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {slots?.notices}

      <section className={styles.lobbyBody} aria-labelledby="online-seats-title">
        <h2 id="online-seats-title" className={styles.cardTitle}>
          Seats
        </h2>
        <ul className={styles.seats}>
          <LobbySeat seat="p1" viewer={seat} member={room.seats.p1} />
          <LobbySeat seat="p2" viewer={seat} member={room.seats.p2} />
        </ul>
      </section>

      <section className={styles.lobbyReady} aria-labelledby="online-ready-title">
        <h2 id="online-ready-title" className={styles.cardTitle}>
          Ready up
        </h2>
        {decks.length > 0 ? (
          <label className={styles.field}>
            <span className={styles.label}>Your deck</span>
            <select
              className={`${styles.input} ${styles.select}`}
              data-testid="online-deck-select"
              value={selectedDeck ?? defaultDeckOptionKey(seat)}
              disabled={selfReady || connection !== "connected"}
              onChange={(event) => {
                const option = decks.find(
                  (candidate) => deckOptionKey(candidate) === event.target.value,
                );
                if (option !== undefined) onSelectDeck?.(option);
              }}
            >
              {decks.map((option) => (
                <option key={deckOptionKey(option)} value={deckOptionKey(option)}>
                  {option.name}
                  {option.isLegal ? "" : " (invalid)"}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <p className={styles.cardText} data-testid="online-lobby-deck-label">
          Your deck: <strong>{selectedLabel}</strong>
        </p>
        <p className={styles.cardText}>
          Opponent&apos;s deck:{" "}
          <strong>
            {them?.deck === undefined
              ? "Not chosen yet"
              : `${them.deck.name} · ${them.deck.legend} · ${them.deck.champion}`}
          </strong>
        </p>
        <div className={styles.readyActions}>
          <button
            type="button"
            className={styles.primary}
            data-testid="online-ready"
            disabled={selfReady || connection !== "connected" || deckBlocked}
            onClick={() => onReady(true)}
          >
            {selfReady ? "Ready" : "Ready"}
          </button>
          {selfReady ? (
            <button
              type="button"
              className={styles.secondary}
              data-testid="online-unready"
              disabled={connection !== "connected"}
              onClick={() => onReady(false)}
            >
              Cancel ready
            </button>
          ) : null}
        </div>
        <p
          className={styles.status}
          role="status"
          data-testid="online-lobby-status"
          data-self-ready={selfReady ? "true" : "false"}
          data-opponent-ready={opponentReady ? "true" : "false"}
        >
          {status}
        </p>
        <p className={styles.seatMeta} data-testid="online-lobby-seats-summary">
          {seatSummary(room.seats.p1)} | {seatSummary(room.seats.p2)}
        </p>
        {slots?.ready}
      </section>

      <footer className={styles.lobbyFooter}>
        {slots?.footer}
        <button
          type="button"
          className={styles.secondary}
          data-testid="online-leave"
          onClick={onLeaveRoom}
        >
          Leave room
        </button>
        <Link href="/online" className={styles.backLink}>
          Back to online
        </Link>
      </footer>
    </main>
  );
}

export { OnlineRoomPanel } from "./online-room-panel";
export type { OnlineRoomPanelProps, OnlineRoomPanelSlots } from "./online-room-panel";
