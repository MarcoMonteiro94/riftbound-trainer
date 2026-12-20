"use client";

/**
 * Offline pack control (#997): caches the catalog, the selected decks' art and
 * the shell routes in Cache Storage, stores the catalog in IndexedDB, requests
 * persistent storage and reports the storage estimate. Copy follows the
 * design system (tokens only, 44px targets, aria-live status).
 */

import { useCallback, useEffect, useState } from "react";
import {
  clearOfflinePack,
  downloadOfflinePack,
  formatPackStatus,
  formatStorageEstimate,
  offlinePackStatus,
} from "@/lib/offline/pack";
import {
  readStorageEstimate,
  type OfflinePackMeta,
  type StorageEstimate,
} from "@/lib/offline/store";
import { useIsOnline } from "./OfflineProvider";
import { PwaInstall } from "./PwaInstall";
import styles from "./offline.module.css";

export interface OfflinePackProps {
  readonly p1: string;
  readonly p2: string;
  readonly p1Label?: string;
  readonly p2Label?: string;
  /** Card names from a local draft (`localStorage`), which the server cannot resolve. */
  readonly extraCardNames?: readonly string[];
}

export function OfflinePack({ p1, p2, p1Label, p2Label, extraCardNames = [] }: OfflinePackProps) {
  const online = useIsOnline();
  const [meta, setMeta] = useState<OfflinePackMeta | null>(null);
  const [estimate, setEstimate] = useState<StorageEstimate | null>(null);
  const [busy, setBusy] = useState<"download" | "clear" | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const refreshEstimate = useCallback(() => {
    void readStorageEstimate()
      .then(setEstimate)
      .catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    void offlinePackStatus()
      .then((stored) => {
        if (cancelled) return;
        setMeta(stored);
        setLoaded(true);
        if (stored) setMessage(formatPackStatus(stored));
      })
      .catch(() => {
        if (!cancelled) setLoaded(true);
      });
    refreshEstimate();
    return () => {
      cancelled = true;
    };
  }, [refreshEstimate]);

  const download = async () => {
    if (busy !== null || !online) return;
    setBusy("download");
    setError(null);
    setMessage("Downloading offline pack…");
    try {
      const next = await downloadOfflinePack({ p1, p2, cards: extraCardNames });
      setMeta(next);
      setMessage(formatPackStatus(next));
      refreshEstimate();
    } catch (cause) {
      const text = cause instanceof Error ? cause.message : "Couldn't download the offline pack.";
      setError(text);
      setMessage("");
    } finally {
      setBusy(null);
    }
  };

  const clear = async () => {
    if (busy !== null) return;
    setBusy("clear");
    setError(null);
    try {
      await clearOfflinePack();
      setMeta(null);
      setMessage("Offline pack cleared. The app shell stays installed.");
      refreshEstimate();
    } catch {
      setError("Couldn't clear the offline pack. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const deckCopy = p1Label && p2Label ? `${p1Label} vs ${p2Label}` : (p1Label ?? p2Label ?? p1);
  const statusText =
    message !== ""
      ? message
      : !loaded
        ? "Checking offline pack…"
        : !online
          ? "You're offline. Connect once to download the offline pack."
          : "Not downloaded yet.";

  return (
    <section
      className={styles.pack}
      aria-labelledby="offline-pack-title"
      data-testid="offline-pack"
      data-state={meta ? "ready" : "empty"}
      data-online={online ? "true" : "false"}
    >
      <div className={styles.packHead}>
        <p className="overline">Offline</p>
        <h3 id="offline-pack-title" className={styles.packTitle}>
          Offline pack
        </h3>
      </div>
      <p className={styles.packText}>
        Save the card catalog, the app shell and the art for {deckCopy} so practice and deck
        building work without a connection.
      </p>
      <p
        className={styles.packStatus}
        role="status"
        aria-live="polite"
        data-testid="offline-pack-status"
      >
        {statusText}
      </p>
      <div className={styles.packActions}>
        <button
          type="button"
          className="btn btn-secondary"
          data-testid="offline-pack-download"
          disabled={busy !== null || !online}
          aria-disabled={busy !== null || !online}
          onClick={() => void download()}
        >
          {busy === "download" ? "Downloading…" : meta ? "Update pack" : "Download offline pack"}
        </button>
        {meta ? (
          <button
            type="button"
            className="btn btn-secondary"
            data-testid="offline-pack-clear"
            disabled={busy !== null}
            aria-disabled={busy !== null}
            onClick={() => void clear()}
          >
            {busy === "clear" ? "Clearing…" : "Clear pack"}
          </button>
        ) : null}
        <PwaInstall />
      </div>
      {estimate ? (
        <p className={styles.packNote} data-testid="offline-pack-storage">
          {formatStorageEstimate(estimate)}
        </p>
      ) : null}
      {meta ? (
        <p className={styles.packNote} data-testid="offline-pack-persist">
          {meta.persisted
            ? "Storage protected by the browser."
            : "Storage may be cleared by the browser when space is low (iOS can evict offline data)."}
        </p>
      ) : null}
      {error !== null ? (
        <p className={styles.packError} role="alert" data-testid="offline-pack-error">
          {error}
        </p>
      ) : null}
    </section>
  );
}
