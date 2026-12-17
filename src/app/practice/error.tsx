"use client";

import { useEffect } from "react";
import { ErrorScreen } from "@/components/states/ErrorScreen";
import { clearActiveMatch } from "@/lib/sim/client";

/**
 * Render error on the practice table (#682). The saved match replays on reload, so a
 * state that crashes the table would crash it again: drop the saved match so
 * "Try again" opens a fresh table instead of looping.
 */
export default function PracticeError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
    clearActiveMatch();
  }, [error]);
  return <ErrorScreen reset={reset} />;
}
