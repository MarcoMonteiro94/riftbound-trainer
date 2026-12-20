"use client";

/**
 * Slot I6b: aviso de oponente desconectado / espera de reconexão na mesa, no
 * painel da sala e no lobby. A conexão do próprio assento tem banner próprio
 * (`online-connection-banner`); aqui só entra a presença do outro assento.
 */

import type { Seat } from "@/lib/sim/engine";
import type { RoomView } from "@/lib/sim/online";
import type { ConnectionStatus } from "@/lib/sim/online/connection";
import styles from "../online.module.css";

export interface PresenceNoticeProps {
  readonly room: RoomView;
  readonly seat: Seat;
  readonly connection: ConnectionStatus;
}

const otherSeat = (seat: Seat): Seat => (seat === "p1" ? "p2" : "p1");

export function PresenceNotice({ room, seat, connection }: PresenceNoticeProps) {
  if (connection !== "connected") return null;
  const opponentSeat = otherSeat(seat);
  const opponent = room.seats[opponentSeat];
  if (opponent === undefined) return null;
  const active = room.status === "playing" || room.status === "lobby";
  if (!active || opponent.connected) return null;
  const text = `${opponent.name} disconnected. Waiting for them to reconnect…`;
  return (
    <p
      className={styles.banner}
      role="status"
      data-testid="presence-notice"
      data-state="opponent-disconnected"
      data-seat={opponentSeat}
      title={text}
    >
      {text}
    </p>
  );
}
