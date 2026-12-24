"use client";

/**
 * Slots I6c de espera/resultado do `MatchLifecycle` online: avisos derivados
 * só da view projetada (nunca `getView` remoto). O de espera só aparece quando
 * o outro assento é quem age no setup; o de resultado só com a partida
 * terminada.
 */

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { useMatchController, usePresence, useView } from "@/lib/sim/client/react";
import {
  deriveLifecycleResult,
  deriveLifecycleWaiting,
} from "@/lib/sim/client/online/priority-state";
import type { ConnectionStatus } from "@/lib/sim/online/connection";
import { useOpponentName } from "@/components/table/opponent-name";
import styles from "../../practice/match-lifecycle.module.css";

export function LifecycleWaitingNotice() {
  const controller = useMatchController();
  const viewer = controller.viewer;
  const view = useView(viewer);
  const opponentName = useOpponentName();
  const waiting = deriveLifecycleWaiting(view, viewer);
  if (waiting === null) return null;
  return (
    <p
      className={styles.muted}
      role="status"
      data-testid="online-lifecycle-waiting"
      data-waiting={waiting.reason}
    >
      Online match — the table updates automatically when {opponentName} acts.
    </p>
  );
}

export function LifecycleResultNotice({
  connection = "connected",
}: {
  readonly connection?: ConnectionStatus;
} = {}) {
  const controller = useMatchController();
  const viewer = controller.viewer;
  const view = useView(viewer);
  const presence = usePresence();
  const opponentSeat = viewer === "p1" ? "p2" : "p1";
  const opponentName = useOpponentName();
  const opponentLeft = presence.seats[opponentSeat].connected === false;
  const roomCode = useSyncExternalStore(
    () => () => undefined,
    () => {
      const match = /^\/online\/room\/([A-Za-z2-9]{4,16})\/?$/.exec(window.location.pathname);
      return match === null ? null : match[1]!.toUpperCase();
    },
    () => null,
  );
  const result = deriveLifecycleResult(view, viewer);
  if (result === null) return null;
  return (
    <>
      {opponentLeft ? (
        <p
          className={styles.muted}
          role="status"
          data-testid="online-result-opponent-left"
          data-state="opponent-left"
        >
          {opponentName} left the room. The rematch was cancelled.
        </p>
      ) : null}
      <p
        className={styles.muted}
        role="status"
        data-testid="online-lifecycle-result"
        data-outcome={result.outcome}
        data-opponent-left={opponentLeft ? "true" : undefined}
      >
        {opponentLeft
          ? "The result is final. Leave the room when you're ready."
          : connection === "closed"
            ? "The result is final for both players."
            : "The result is final for both players. Rematch or leave the room when you're ready."}
      </p>
      {roomCode === null ? null : connection === "closed" ? (
        // A aba perdeu o assento (#1488): daqui nada mais sai.
        <button type="button" className={styles.secondary} data-testid="watch-link-result" disabled>
          Watch room
        </button>
      ) : (
        <Link
          href={`/online/watch/${roomCode}`}
          className={styles.secondary}
          data-testid="watch-link-result"
        >
          Watch room
        </Link>
      )}
    </>
  );
}
