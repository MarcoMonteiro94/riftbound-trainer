"use client";

/** Linha de um assento no lobby online. */

import type { Seat } from "@/lib/sim/engine";
import type { SeatView } from "@/lib/sim/online";
import styles from "./online.module.css";

export interface LobbySeatProps {
  readonly seat: Seat;
  readonly viewer: Seat;
  readonly member: SeatView | undefined;
}

export function LobbySeat({ seat, viewer, member }: LobbySeatProps) {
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
