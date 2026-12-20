"use client";

import { WifiOff } from "lucide-react";
import { useIsOnline } from "./OfflineProvider";
import styles from "./offline.module.css";

export function OfflineStatusBanner({
  compact = false,
  testId = "offline-banner",
}: {
  readonly compact?: boolean;
  readonly testId?: string;
}) {
  const online = useIsOnline();
  if (online) return null;
  return (
    <div
      className={compact ? styles.offlineCompact : styles.offlineBanner}
      role="status"
      aria-live="polite"
      data-testid={testId}
    >
      <WifiOff aria-hidden="true" size={15} strokeWidth={1.8} />
      <span>
        {compact
          ? "Offline · playing locally"
          : "Offline — practice vs the bot, decks and the card library still work. Online play needs a connection."}
      </span>
    </div>
  );
}
