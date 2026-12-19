"use client";

/** Botão de rematch do painel da sala/Sup (F7 I7b, extraído do lobby). */

import type { RematchView } from "@/lib/sim/online";
import styles from "../online.module.css";

export interface RoomRematchButtonProps {
  readonly youVoted: boolean;
  readonly rematch: RematchView;
  readonly onRematch: () => void;
}

export function RoomRematchButton({ youVoted, rematch, onRematch }: RoomRematchButtonProps) {
  return (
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
  );
}
