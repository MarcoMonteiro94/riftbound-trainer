"use client";

import Link from "next/link";
import { useState } from "react";
import type { Seat } from "@/lib/sim/engine";
import type { DeckChoice, PresenceView, RematchView, RoomView, SeatView } from "@/lib/sim/online";
import type { ConnectionStatus } from "@/lib/sim/online/connection";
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

function CopyInviteButton({
  url,
  testId = "online-copy-invite",
}: {
  readonly url: string;
  readonly testId?: string;
}) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setFailed(false);
    } catch {
      setCopied(false);
      setFailed(true);
    }
  };
  return (
    <div className={styles.copyRow}>
      <button type="button" className={styles.secondary} data-testid={testId} onClick={copy}>
        {copied ? "Link copied" : "Copy invite link"}
      </button>
      {failed ? (
        <span className={styles.copyFallback} data-testid="online-invite-url">
          {url}
        </span>
      ) : null}
    </div>
  );
}

function seatSummary(member: SeatView | undefined): string {
  if (member === undefined) return "Empty";
  return `${member.name} · ${member.connected ? "Connected" : "Disconnected"} · ${member.ready ? "Ready" : "Not ready"}`;
}

function LobbySeat({
  seat,
  viewer,
  member,
}: {
  readonly seat: Seat;
  readonly viewer: Seat;
  readonly member: SeatView | undefined;
}) {
  return (
    <li
      className={styles.seat}
      data-testid={`online-seat-${seat}`}
      data-you={seat === viewer ? "true" : undefined}
      data-ready={member?.ready === true ? "true" : "false"}
      data-connected={member?.connected === true ? "true" : "false"}
    >
      <span className={styles.seatName}>
        {seat === "p1" ? "Player 1" : "Player 2"}
        {seat === viewer ? " (You)" : ""}
      </span>
      <strong className={styles.seatMember}>
        {member?.name ?? (seat === "p2" ? "Waiting for opponent" : "Not joined")}
      </strong>
      <span className={styles.seatMeta}>
        {member === undefined
          ? "No one here yet"
          : `${member.connected ? "Connected" : "Disconnected"} · ${member.ready ? "Ready" : "Not ready"}`}
      </span>
      {member?.deck !== undefined ? (
        <span className={styles.seatMeta}>
          Deck: {member.deck.name} · {member.deck.legend} · {member.deck.champion}
        </span>
      ) : null}
    </li>
  );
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
      </section>

      <footer className={styles.lobbyFooter}>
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

export interface OnlineRoomPanelProps {
  readonly room: RoomView;
  readonly seat: Seat;
  readonly opponentName: string;
  readonly inviteUrl: string;
  readonly presence?: PresenceView;
  readonly rematch: RematchView;
  readonly onRematch: () => void;
  readonly onLeaveRoom: () => void;
}

/** The online room panel shown in the Setup drawer of the table. */
export function OnlineRoomPanel({
  room,
  seat,
  opponentName,
  inviteUrl,
  presence,
  rematch,
  onRematch,
  onLeaveRoom,
}: OnlineRoomPanelProps) {
  const opponent = otherSeat(seat);
  const self = room.seats[seat];
  const them = room.seats[opponent];
  const youVoted = rematch.votes.includes(seat);
  return (
    <section
      className={styles.panel}
      aria-labelledby="online-room-panel-title"
      data-testid="online-room-panel"
    >
      <h2 id="online-room-panel-title" className={styles.panelTitle}>
        Online room
      </h2>
      <div className={styles.roomCodeRow}>
        <span className={styles.label}>Room code</span>
        <strong className={styles.roomCode} data-testid="online-room-code">
          {room.code}
        </strong>
      </div>
      <CopyInviteButton url={inviteUrl} testId="online-copy-invite" />
      <ul className={styles.seats}>
        <li className={styles.seat} data-testid={`online-seat-${seat}`}>
          <span className={styles.seatName}>{seat === "p1" ? "Player 1" : "Player 2"} (You)</span>
          <strong className={styles.seatMember}>{self?.name ?? "You"}</strong>
          <span className={styles.seatMeta}>
            {presence?.seats[seat].connected === false || self?.connected === false
              ? "Disconnected"
              : "Connected"}{" "}
            · {self?.ready ? "Ready" : "Not ready"}
          </span>
        </li>
        <li className={styles.seat} data-testid={`online-seat-${opponent}`}>
          <span className={styles.seatName}>{opponent === "p1" ? "Player 1" : "Player 2"}</span>
          <strong className={styles.seatMember}>{opponentName}</strong>
          <span className={styles.seatMeta}>
            {presence?.seats[opponent].connected === false || them?.connected === false
              ? "Disconnected"
              : them === undefined
                ? "Waiting for opponent"
                : "Connected"}{" "}
            · {them?.ready ? "Ready" : "Not ready"}
          </span>
        </li>
      </ul>
      <div className={styles.panelActions}>
        <button
          type="button"
          className={styles.secondary}
          data-testid="online-rematch"
          disabled={youVoted || rematch.status === "starting"}
          onClick={onRematch}
        >
          {rematch.status === "starting"
            ? "Starting rematch…"
            : youVoted
              ? "Waiting for Opponent…"
              : rematch.votes.length > 0
                ? "Rematch"
                : "Rematch"}
        </button>
        <button
          type="button"
          className={styles.secondary}
          data-testid="online-leave"
          onClick={onLeaveRoom}
        >
          Leave room
        </button>
      </div>
    </section>
  );
}
