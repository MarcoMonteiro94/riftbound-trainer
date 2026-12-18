"use client";

/**
 * Hooks do modo online (F7 I4): conexão, rejeição de intent, relógios, presença
 * e rematch, lidos do `RemoteMatchController` pelo mesmo
 * `useSyncExternalStore` dos hooks da partida.
 */

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { MatchController } from "../match-controller";
import type { RemoteMatchController } from "../online-controller";
import type { MatchClocks, PresenceView, RematchView } from "@/lib/sim/online";
import type { ConnectionStatus } from "@/lib/sim/online/connection";
import { useMatchController } from "./match-context";

function remoteOf(controller: MatchController): RemoteMatchController | null {
  return controller.online === true && "applyServerMessage" in controller
    ? (controller as RemoteMatchController)
    : null;
}

function useRemoteRead<T>(read: (remote: RemoteMatchController) => T, fallback: T): T {
  const controller = useMatchController();
  const remote = remoteOf(controller);
  const getSnapshot = useCallback(
    () => (remote === null ? fallback : read(remote)),
    [remote, read, fallback],
  );
  return useSyncExternalStore(
    useCallback((onChange: () => void) => controller.subscribe(onChange), [controller]),
    getSnapshot,
    getSnapshot,
  );
}

const EMPTY_CLOCKS: MatchClocks = { actionDeadlineAt: {}, disconnectDeadlineAt: {} };
const EMPTY_PRESENCE: PresenceView = {
  seats: {
    p1: { connected: false, name: "Player 1" },
    p2: { connected: false, name: "Player 2" },
  },
  spectators: 0,
};
const EMPTY_REMATCH: RematchView = { status: "idle", votes: [] };

/** Live connection status plus the id of the intent still in flight. */
export function useOnlineConnection(): {
  readonly status: ConnectionStatus;
  readonly pendingIntentId: string | null;
} {
  const controller = useMatchController();
  const remote = remoteOf(controller);
  const read = useCallback(
    () =>
      remote?.getConnection() ?? {
        status: "closed" as ConnectionStatus,
        pendingIntentId: null,
      },
    [remote],
  );
  const [value, setValue] = useState(read);
  useEffect(() => {
    if (remote === null) return;
    const update = () =>
      setValue((previous) => {
        const next = read();
        return previous.status === next.status && previous.pendingIntentId === next.pendingIntentId
          ? previous
          : next;
      });
    const unsubscribe = controller.subscribe(update);
    const timer = setInterval(update, 250);
    update();
    return () => {
      unsubscribe();
      clearInterval(timer);
    };
  }, [controller, remote, read]);
  return value;
}

/** The last server rejection to show in the play toast, or null. */
export function useIntentRejection(): {
  readonly nonce: number;
  readonly code: string;
  readonly message: string;
} | null {
  return useRemoteRead(
    useCallback((remote) => remote.getLastRejection(), []),
    null,
  );
}

export function useMatchClocks(): MatchClocks {
  return useRemoteRead(
    useCallback((remote) => remote.getClocks(), []),
    EMPTY_CLOCKS,
  );
}

export function usePresence(): PresenceView {
  return useRemoteRead(
    useCallback((remote) => remote.getPresence(), []),
    EMPTY_PRESENCE,
  );
}

export function useRematch(): RematchView {
  return useRemoteRead(
    useCallback((remote) => remote.getRematch(), []),
    EMPTY_REMATCH,
  );
}
