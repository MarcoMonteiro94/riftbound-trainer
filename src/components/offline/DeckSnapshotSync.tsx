"use client";

/**
 * Mirrors the deck list into IndexedDB and refreshes the server data when the
 * connection comes back, so saved decks never depend on one request (#997).
 */

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { PlayDeckView } from "@/app/play/play-decks";
import { readDeckSnapshot, saveDeckSnapshot } from "@/lib/offline/store";
import { isOfflineNow, useIsOnline } from "./OfflineProvider";

export function DeckSnapshotSync({ decks }: { readonly decks: readonly PlayDeckView[] }) {
  const router = useRouter();
  const online = useIsOnline();
  const wasOnline = useRef(online);

  useEffect(() => {
    if (online && !wasOnline.current) router.refresh();
    wasOnline.current = online;
  }, [online, router]);

  useEffect(() => {
    // Cached HTML offline can carry an older deck list: never overwrite the snapshot with it.
    // Depending only on `decks` makes reconnect wait for the refreshed server props.
    if (isOfflineNow()) return;
    void saveDeckSnapshot(decks).catch(() => {});
  }, [decks]);

  return null;
}

/** The saved deck snapshot, loaded only while offline. */
export function useOfflineDeckSnapshot(active: boolean): readonly PlayDeckView[] | null {
  const [decks, setDecks] = useState<readonly PlayDeckView[] | null>(null);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void readDeckSnapshot()
      .then((snapshot) => {
        if (!cancelled) setDecks(snapshot?.decks ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [active]);
  return decks;
}
