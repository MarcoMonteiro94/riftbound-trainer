"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { connectOnline, type OnlineConnection } from "@/lib/sim/online/connection";
import { PROTOCOL_VERSION } from "@/lib/sim/online";
import { useIsOnline } from "@/components/offline/OfflineProvider";
import type { OnlineDeckOption } from "./online-decks";
import {
  ONLINE_ROOM_CODE,
  onlineWsUrl,
  writeOnlineName,
  writeOnlineSession,
} from "./online-session";
import type { MatchMode } from "@/lib/sim/online";
import { QuickMatchEntry } from "./slots/quick-match-entry";
import { WatchEntry } from "./slots/watch-entry";
import styles from "./online.module.css";

export interface OnlineHubProps {
  /** `?seed=<n>` is only for tests/replay; absent means a random seed on the server. */
  readonly seedParam?: string;
  /** `?notice=room-closed` shows why the hub brought the player back. */
  readonly noticeParam?: string;
  /** Starters and legal saved decks offered to Quick match (default Annie). */
  readonly decks?: readonly OnlineDeckOption[];
  /** `?mode=ranked` selects the ranked queue without changing the hub layout. */
  readonly modeParam?: string;
}

function parseSeed(raw: string | undefined): { readonly seed?: number; readonly error?: string } {
  const text = raw?.trim() ?? "";
  if (text === "") return {};
  if (!/^\d+$/.test(text)) {
    return { error: "Seed must be a whole number between 0 and 4294967295." };
  }
  const value = Number(text);
  if (!Number.isSafeInteger(value) || value < 0 || value > 0xffffffff) {
    return { error: "Seed must be a whole number between 0 and 4294967295." };
  }
  return { seed: value };
}

const ROOM_CLOSED_NOTICE = "The room was closed because the host left.";

export function OnlineHub({ seedParam, noticeParam, decks, modeParam }: OnlineHubProps) {
  const router = useRouter();
  const online = useIsOnline();
  const [name, setName] = useState("");
  const [joinName, setJoinName] = useState("");
  const [code, setCode] = useState("");
  const [seedText, setSeedText] = useState(seedParam ?? "");
  const [practice, setPractice] = useState(false);
  const [busy, setBusy] = useState<"create" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const connectionRef = useRef<OnlineConnection | null>(null);
  const hubMode: MatchMode = modeParam === "ranked" ? "ranked" : "casual";
  const parsedSeed = parseSeed(seedText);
  const seedError = parsedSeed.error ?? null;
  const notice = noticeParam === "room-closed" ? ROOM_CLOSED_NOTICE : null;

  useEffect(() => {
    if (notice !== null) window.history.replaceState(null, "", window.location.pathname);
  }, [notice]);

  useEffect(() => {
    return () => {
      connectionRef.current?.dispose();
      connectionRef.current = null;
    };
  }, []);

  const createRoom = (event: React.FormEvent) => {
    event.preventDefault();
    if (!online) {
      setError("You're offline. Online play needs a connection.");
      return;
    }
    if (seedError !== null) {
      setError(seedError);
      return;
    }
    if (busy !== null) return;
    setError(null);
    setBusy("create");
    const trimmed = name.trim();
    let settled = false;
    const connection = connectOnline({
      url: onlineWsUrl(),
      hello: () => ({
        type: "hello",
        v: PROTOCOL_VERSION,
        action: "create",
        ...(trimmed === "" ? {} : { name: trimmed }),
        ...(parsedSeed.seed === undefined ? {} : { seed: parsedSeed.seed }),
        ...(practice ? { practice: true } : {}),
      }),
      handlers: {
        onStatus(status) {
          if (!settled && (status === "reconnecting" || status === "closed")) {
            settled = true;
            setBusy(null);
            setError("Could not reach the game server.");
            connection.dispose();
          }
        },
        onMessage(message) {
          if (message.type === "welcome") {
            if (message.token !== undefined && message.seat !== undefined) {
              writeOnlineSession(message.roomCode, message.token, message.seat);
            }
            if (trimmed !== "") writeOnlineName(trimmed);
            settled = true;
            setBusy(null);
            connection.dispose();
            router.push(`/online/room/${message.roomCode}`);
          } else if (message.type === "error") {
            settled = true;
            setBusy(null);
            setError(message.message);
            connection.dispose();
          }
        },
      },
    });
    connectionRef.current = connection;
  };

  const joinRoom = (event: React.FormEvent) => {
    event.preventDefault();
    if (!online) {
      setError("You're offline. Online play needs a connection.");
      return;
    }
    setError(null);
    const normalized = code.trim().toUpperCase();
    if (!ONLINE_ROOM_CODE.test(normalized)) {
      setError("Enter a room code (4–16 uppercase letters and digits).");
      return;
    }
    writeOnlineName(joinName);
    router.push(`/online/room/${normalized}`);
  };

  return (
    <main className={styles.hub}>
      <header className={styles.hubHead}>
        <Link href="/play" className={styles.backLink}>
          Back to Play
        </Link>
        <p className={styles.kicker}>Play online</p>
        <h1 className={styles.heading}>Online 1v1</h1>
        <p className={styles.lede}>
          Create a room and share the link, or join a friend with their room code. Both players use
          the same table you know from practice.
        </p>
      </header>

      {!online ? (
        <p className={styles.banner} role="status" data-testid="online-offline-banner">
          You&apos;re offline. Online play needs a connection — practice vs the bot still works
          offline from Play.
        </p>
      ) : null}
      {notice !== null ? (
        <p className={styles.banner} role="status" data-testid="online-hub-notice">
          {notice}
        </p>
      ) : null}
      {seedError !== null ? (
        <p className={styles.error} role="alert" data-testid="online-seed-error">
          {seedError}
        </p>
      ) : null}
      {error !== null ? (
        <p className={styles.error} role="alert" data-testid="online-hub-error">
          {error}
        </p>
      ) : null}

      <div className={styles.hubGrid}>
        <section className={styles.card} aria-labelledby="online-create-title">
          <h2 id="online-create-title" className={styles.cardTitle}>
            Create room
          </h2>
          <p className={styles.cardText}>You take Player 1. Your friend joins with the link.</p>
          <form className={styles.form} onSubmit={createRoom}>
            <label className={styles.field}>
              <span className={styles.label}>Your name</span>
              <input
                className={styles.input}
                data-testid="online-create-name"
                name="name"
                value={name}
                maxLength={24}
                placeholder="Player 1"
                autoComplete="off"
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label className={styles.field}>
              <span className={styles.label}>Seed (optional)</span>
              <input
                className={`${styles.input} ${styles.codeInput}`}
                data-testid="online-seed"
                name="seed"
                inputMode="numeric"
                value={seedText}
                placeholder="Random"
                autoComplete="off"
                aria-invalid={seedError !== null || undefined}
                onChange={(event) => setSeedText(event.target.value.replace(/[^0-9]/g, ""))}
              />
            </label>
            <label className={styles.checkField}>
              <input
                type="checkbox"
                className={styles.checkbox}
                data-testid="online-practice"
                name="practice"
                checked={practice}
                onChange={(event) => setPractice(event.target.checked)}
              />
              <span>
                <span className={styles.checkLabel}>Practice room (Undo)</span>
                <span className={styles.checkHint}>
                  Both seats can undo and redo moves. Standard rooms play without Undo.
                </span>
              </span>
            </label>
            <button
              type="submit"
              className={styles.primary}
              data-testid="online-create"
              disabled={busy !== null || seedError !== null || !online}
            >
              {busy === "create" ? "Creating room…" : "Create room"}
            </button>
          </form>
        </section>

        <section className={styles.card} aria-labelledby="online-join-title">
          <h2 id="online-join-title" className={styles.cardTitle}>
            Join with code
          </h2>
          <p className={styles.cardText}>Enter the 8-character code from the room link.</p>
          <form className={styles.form} onSubmit={joinRoom}>
            <label className={styles.field}>
              <span className={styles.label}>Your name</span>
              <input
                className={styles.input}
                data-testid="online-join-name"
                name="join-name"
                value={joinName}
                maxLength={24}
                placeholder="Player 2"
                autoComplete="off"
                onChange={(event) => setJoinName(event.target.value)}
              />
            </label>
            <label className={styles.field}>
              <span className={styles.label}>Room code</span>
              <input
                className={`${styles.input} ${styles.codeInput}`}
                data-testid="online-join-code"
                name="room-code"
                value={code}
                maxLength={16}
                placeholder="ABCD2345"
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setCode(event.target.value.toUpperCase())}
              />
            </label>
            <button
              type="submit"
              className={styles.secondary}
              data-testid="online-join"
              disabled={!online}
            >
              Join room
            </button>
          </form>
        </section>
      </div>

      <section className={styles.coming} aria-label="More ways to play">
        <QuickMatchEntry decks={decks} mode={hubMode} />
        <WatchEntry />
      </section>
    </main>
  );
}
