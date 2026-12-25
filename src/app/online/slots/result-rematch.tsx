"use client";

/** Ações de rematch do resultado online (F7 I7b, extraído do lifecycle). */

import type { RematchView } from "@/lib/sim/online";
import { useMatchController, usePresence } from "@/lib/sim/client/react";
import styles from "../../practice/match-lifecycle.module.css";

export interface OnlineResultRematchProps {
  readonly youVoted: boolean;
  readonly opponentVoted: boolean;
  readonly status: RematchView["status"];
  readonly onRematch: () => void;
  /** The socket is gone for good: nothing can be asked from here. */
  readonly closed?: boolean;
}

export function OnlineResultRematch({
  youVoted,
  opponentVoted,
  status,
  onRematch,
  closed = false,
}: OnlineResultRematchProps) {
  const controller = useMatchController();
  const opponentSeat = controller.viewer === "p1" ? "p2" : "p1";
  const presence = usePresence();
  const opponentGone = presence.seats[opponentSeat].connected === false;
  return (
    <>
      {!opponentGone && opponentVoted && !youVoted ? (
        <p className={styles.muted} data-testid="online-rematch-hint" role="status">
          Opponent wants a rematch.
        </p>
      ) : null}
      {status === "starting" ? (
        <p className={styles.muted} data-testid="online-rematch-starting" role="status">
          Starting rematch…
        </p>
      ) : opponentGone ? null : (
        <button
          type="button"
          // Nesta aba não dá mais para pedir: o botão fica como os vizinhos desligados.
          className={`${closed ? styles.secondary : styles.primary} ${styles.resultPrimary}`}
          data-primary={closed ? undefined : "true"}
          data-testid="online-rematch"
          disabled={youVoted || closed}
          onClick={onRematch}
        >
          {youVoted ? "Waiting for Opponent…" : "Rematch"}
        </button>
      )}
    </>
  );
}
