"use client";

/**
 * Lobby da sala online (F7 I4/I5): código, link de convite, assentos,
 * presença e Ready. Slots estáveis (`slots`) deixam I6–I9 plugar avisos,
 * links e controles sem editar este arquivo.
 */

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Seat } from "@/lib/sim/engine";
import type { RoomView, SeatView } from "@/lib/sim/online";
import type { ConnectionStatus } from "@/lib/sim/online/connection";
import { CopyInviteButton } from "./copy-invite-button";
import { LobbySeat } from "./lobby-seat";
import { DeckArt, DeckBadge, OnlineDeckPicker } from "./online-deck-picker";
import {
  deckMeta,
  deckOptionKey,
  defaultDeckOptionKey,
  type OnlineDeckOption,
} from "./online-decks";
import styles from "./online.module.css";

export {
  deckChoiceOf,
  deckKeyForSummary,
  deckOptionKey,
  defaultDeckOptionKey,
  syncSelectedDeckKey,
  type OnlineDeckOption,
} from "./online-decks";

const DEFAULT_STARTERS: Readonly<Record<Seat, string>> = {
  p1: "Annie – Dark Child",
  p2: "Garen – Might of Demacia",
};

export interface OnlineDeckError {
  readonly message: string;
  readonly issues: readonly { readonly code: string; readonly message: string }[];
}

const otherSeat = (seat: Seat): Seat => (seat === "p1" ? "p2" : "p1");

const subscribeOrigin = () => () => {};
const originSnapshot = (): string => (typeof window === "undefined" ? "" : window.location.origin);
const originServerSnapshot = (): string => "";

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
  const [pickerOpen, setPickerOpen] = useState(false);
  const [draftKey, setDraftKey] = useState<string | undefined>(undefined);
  const changeRef = useRef<HTMLButtonElement | null>(null);
  const pickerWasOpen = useRef(false);

  useEffect(() => {
    if (pickerWasOpen.current && !pickerOpen) changeRef.current?.focus();
    pickerWasOpen.current = pickerOpen;
  }, [pickerOpen]);
  const origin = useSyncExternalStore(subscribeOrigin, originSnapshot, originServerSnapshot);
  const selectedLabel =
    selected === undefined
      ? (self?.deck?.name ?? DEFAULT_STARTERS[seat])
      : `${selected.name} · ${selected.legend === selected.name ? selected.name : selected.legend}`;
  const deckBlocked = deckError !== null || selected?.isLegal === false;
  const url = inviteUrl ?? (origin === "" ? "" : `${origin}/online/room/${room.code}`);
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
    <main
      className={styles.lobby}
      data-testid="online-lobby"
      data-picker-open={pickerOpen ? "true" : "false"}
    >
      <header className={styles.lobbyHead}>
        <div className={styles.lobbyIntro}>
          <p className={styles.kicker}>Online lobby</p>
          <h1 className={styles.heading}>Room</h1>
          <p className={styles.lede}>Invite a friend, pick your deck, and get ready to play.</p>
        </div>
        <div className={styles.lobbyMeta}>
          <p className={styles.metaChip} data-testid="online-lobby-source">
            Room {room.code}
            {room.seed !== undefined ? ` · Seed ${room.seed}` : ""}
          </p>
          <p
            className={`${styles.metaChip} ${styles.metaChipGold}`}
            data-testid="online-lobby-mode"
            data-practice={room.practice ? "true" : "false"}
          >
            {room.practice ? "Practice room · Undo and Redo available" : "Standard room"}
          </p>
        </div>
      </header>
      <section className={styles.inviteCard} aria-label="Invite">
        <div className={styles.inviteCopy}>
          <span className={styles.label}>Room code</span>
          <strong className={styles.roomCode} data-testid="online-room-code">
            {room.code}
          </strong>
          <p className={styles.inviteHint}>
            Share the code or link so your opponent can join this lobby.
          </p>
        </div>
        <CopyInviteButton url={url} showUrl />
        {slots?.header}
      </section>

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

      <div className={styles.lobbyGrid}>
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
            <div className={styles.deckRow} data-testid="lobby-deck-summary">
              {selected === undefined ? null : (
                <>
                  <DeckArt option={selected} size="row" />
                  <span className={styles.deckInfo}>
                    <span className={styles.eyebrow}>Your deck</span>
                    <span
                      className={styles.deckName}
                      data-testid="selected-deck-name"
                      title={selected.name}
                    >
                      {selected.name}
                    </span>
                    <span className={styles.deckMeta}>{deckMeta(selected)}</span>
                  </span>
                  <DeckBadge legal={selected.isLegal} />
                </>
              )}
              <button
                ref={changeRef}
                type="button"
                className={styles.secondary}
                data-testid="deck-change"
                aria-label="Change deck"
                disabled={selfReady || connection !== "connected"}
                onClick={() => {
                  setDraftKey(selectedDeck ?? defaultDeckOptionKey(seat));
                  setPickerOpen(true);
                }}
              >
                Change
              </button>
            </div>
          ) : null}
          {pickerOpen ? (
            <OnlineDeckPicker
              decks={decks}
              selectedKey={draftKey ?? selectedDeck ?? defaultDeckOptionKey(seat)}
              onSelect={setDraftKey}
              onUse={(option) => {
                onSelectDeck?.(option);
                setPickerOpen(false);
                setDraftKey(undefined);
              }}
              onCancel={() => {
                setPickerOpen(false);
                setDraftKey(undefined);
              }}
            />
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
            className={`${styles.status} ${styles.readyStatus}`}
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
      </div>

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
