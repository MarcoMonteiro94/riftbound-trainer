"use client";

/** Live connection status plus the id of the intent still in flight. */

import { useCallback, useEffect, useState } from "react";
import type { ConnectionStatus } from "@/lib/sim/online/connection";
import { useMatchController } from "./match-context";
import { remoteOf } from "./online-remote-read";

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
