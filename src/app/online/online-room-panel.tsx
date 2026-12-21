"use client";

/**
 * Painel "Online room" no Setup da mesa (F7 I4): código, convite, presença
 * dos assentos, rematch e sair. Botões de feature ficam nos slots de
 * `slots/` e `slots` opcionais deixam I6–I9 acrescentar avisos/links.
 */

import type { ReactNode } from "react";
import type { Seat } from "@/lib/sim/engine";
import type { PresenceView, RematchView, RoomView } from "@/lib/sim/online";
import { CopyInviteButton } from "./copy-invite-button";
import { RoomLeaveButton } from "./slots/room-leave-button";
import { RoomRematchButton } from "./slots/room-rematch-button";
import styles from "./online.module.css";

const otherSeat = (seat: Seat): Seat => (seat === "p1" ? "p2" : "p1");

export interface OnlineRoomPanelSlots {
  readonly header?: ReactNode;
  readonly notices?: ReactNode;
  readonly actions?: ReactNode;
}

export interface OnlineRoomPanelProps {
  readonly room: RoomView;
  readonly seat: Seat;
  readonly opponentName: string;
  readonly inviteUrl: string;
  readonly presence?: PresenceView;
  readonly rematch: RematchView;
  readonly slots?: OnlineRoomPanelSlots;
  readonly onRematch: () => void;
  readonly onLeaveRoom: () => void;
}

export function OnlineRoomPanel({
  room,
  seat,
  opponentName,
  inviteUrl,
  presence,
  rematch,
  slots,
  onRematch,
  onLeaveRoom,
}: OnlineRoomPanelProps) {
  const opponent = otherSeat(seat);
  const self = room.seats[seat];
  const them = room.seats[opponent];
  const youVoted = rematch.votes.includes(seat);
  const opponentConnected =
    presence === undefined ? them?.connected !== false : presence.seats[opponent].connected;
  return (
    <section
      className={styles.panel}
      aria-labelledby="online-room-panel-title"
      data-testid="online-room-panel"
      data-practice={room.practice ? "true" : "false"}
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
      {slots?.header}
      {slots?.notices}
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
        {slots?.actions}
        {room.status === "finished" && opponentConnected ? (
          <RoomRematchButton youVoted={youVoted} rematch={rematch} onRematch={onRematch} />
        ) : null}
        <RoomLeaveButton onLeaveRoom={onLeaveRoom} />
      </div>
    </section>
  );
}
