"use client";

/** Ação de sair da sala no resultado online (F7 I7a, extraído do lifecycle). */

import styles from "../../practice/match-lifecycle.module.css";

export interface OnlineResultConcedeProps {
  readonly onLeaveRoom: () => void;
}

export function OnlineResultConcede({ onLeaveRoom }: OnlineResultConcedeProps) {
  return (
    <button
      type="button"
      className={styles.secondary}
      data-testid="online-leave"
      onClick={onLeaveRoom}
    >
      Leave room
    </button>
  );
}
