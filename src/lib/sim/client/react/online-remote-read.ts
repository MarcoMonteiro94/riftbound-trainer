"use client";

/**
 * Leitura reativa do `RemoteMatchController` para os hooks online: o mesmo
 * `useSyncExternalStore` dos hooks da partida, com fallback quando o
 * controller é local (prática).
 */

import { useCallback, useSyncExternalStore } from "react";
import type { MatchController } from "../match-controller";
import type { RemoteMatchController } from "../online-controller";
import { useMatchController } from "./match-context";

export function remoteOf(controller: MatchController): RemoteMatchController | null {
  return controller.online === true && "applyServerMessage" in controller
    ? (controller as RemoteMatchController)
    : null;
}

export function useRemoteRead<T>(read: (remote: RemoteMatchController) => T, fallback: T): T {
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
