"use client";

/** Last server rejection to show in the play toast, or null. */

import { useCallback } from "react";
import { useRemoteRead } from "./online-remote-read";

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
