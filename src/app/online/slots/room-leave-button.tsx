"use client";

/** Botão de sair da sala no painel da sala/Sup (F7 I7a, extraído do lobby). */

import styles from "../online.module.css";

export interface RoomLeaveButtonProps {
  readonly onLeaveRoom: () => void;
}

export function RoomLeaveButton({ onLeaveRoom }: RoomLeaveButtonProps) {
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
