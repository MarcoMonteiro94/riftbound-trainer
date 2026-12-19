"use client";

/** Server action/disconnect deadlines for both seats (F7 I6a). */

import { useCallback } from "react";
import type { MatchClocks } from "@/lib/sim/online";
import { useRemoteRead } from "./online-remote-read";

const EMPTY_CLOCKS: MatchClocks = { actionDeadlineAt: {}, disconnectDeadlineAt: {} };

export function useMatchClocks(): MatchClocks {
  return useRemoteRead(
    useCallback((remote) => remote.getClocks(), []),
    EMPTY_CLOCKS,
  );
}
