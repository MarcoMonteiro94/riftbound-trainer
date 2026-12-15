"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { BotLevel } from "@/lib/sim/ai";
import { DEFAULT_PRACTICE_DECKS, type SavedPracticeDeck } from "@/lib/sim/client";
import { writeEquippedDeck } from "@/app/play/equipped-deck";
import { DEFAULT_HOT_SEAT_PREFS, type HotSeatPrefs } from "./practice-controls";
import { PracticeSession } from "./practice-session";
import {
  BOT_LEVEL_CHANGE_EVENT,
  opponentOf,
  parsePracticeParams,
  practiceHref,
  practiceSetupHref,
  randomSeed,
  storeBotLevel,
  storedBotLevel,
  withStoredLevel,
  type PracticeSetup,
} from "./practice-params";
import styles from "./practice.module.css";

interface SavedDeckProps {
  readonly savedDecks: readonly SavedPracticeDeck[];
  readonly savedDecksUnavailable: boolean;
}

/** The level saved in localStorage, read after hydration (null on the server). */
function useStoredBotLevel(): BotLevel | null {
  return useSyncExternalStore(
    (notify) => {
      window.addEventListener(BOT_LEVEL_CHANGE_EVENT, notify);
      window.addEventListener("storage", notify);
      return () => {
        window.removeEventListener(BOT_LEVEL_CHANGE_EVENT, notify);
        window.removeEventListener("storage", notify);
      };
    },
    storedBotLevel,
    () => null,
  );
}

/** Reads the query string and mounts the match it names. */
export function PracticeMatch({ savedDecks, savedDecksUnavailable }: SavedDeckProps) {
  const searchParams = useSearchParams();
  const params = useMemo(
    () => parsePracticeParams(searchParams, savedDecks),
    [searchParams, savedDecks],
  );
  // Above the keyed table: the hot-seat preferences survive a new seed or deck.
  const [prefs, setPrefs] = useState(DEFAULT_HOT_SEAT_PREFS);
  const storedLevel = useStoredBotLevel();
  const urlLevel = params.kind === "seed" || params.kind === "scenario" ? params.level : undefined;
  const router = useRouter();
  useEffect(() => {
    if (urlLevel) storeBotLevel(urlLevel);
  }, [urlLevel]);

  if (params.kind === "missing-seed") return <PickSeed query={searchParams.toString()} />;
  if (params.kind === "invalid") return <InvalidSetup reason={params.reason} />;
  const setup = withStoredLevel(params, storedLevel);
  const selectLevel = (level: BotLevel) => {
    storeBotLevel(level);
    router.push(practiceSetupHref({ ...setup, level }));
  };
  // One match per setup: a new seed or scenario remounts the table with a new
  // controller; anything else (a hash change, a re-render, a new level) keeps the match.
  const key =
    setup.kind === "seed"
      ? `seed:${setup.seed}:${opponentOf(setup)}:${(setup.decks ?? DEFAULT_PRACTICE_DECKS).p1}:${(setup.decks ?? DEFAULT_PRACTICE_DECKS).p2}`
      : `scenario:${setup.id}:${opponentOf(setup)}`;
  return (
    <PracticeTable
      key={key}
      setup={setup}
      prefs={prefs}
      onPrefsChange={setPrefs}
      onLevelChange={selectLevel}
      savedDecks={savedDecks}
      savedDecksUnavailable={savedDecksUnavailable}
    />
  );
}

function PracticeTable({
  setup,
  prefs,
  onPrefsChange,
  onLevelChange,
  savedDecks,
  savedDecksUnavailable,
}: SavedDeckProps & {
  setup: PracticeSetup;
  prefs: HotSeatPrefs;
  onPrefsChange: (prefs: HotSeatPrefs) => void;
  onLevelChange: (level: BotLevel) => void;
}) {
  const router = useRouter();
  const decks = (setup.kind === "seed" ? setup.decks : undefined) ?? DEFAULT_PRACTICE_DECKS;
  const level = setup.level;
  return (
    <PracticeSession
      setup={setup}
      savedDecks={savedDecks}
      savedDecksUnavailable={savedDecksUnavailable}
      onNewGame={() => router.push(practiceHref(randomSeed(), decks, opponentOf(setup), level))}
      onDecksChange={
        setup.kind === "seed"
          ? (next) => {
              if (next.p1 !== decks.p1) writeEquippedDeck(next.p1);
              router.push(practiceHref(setup.seed, next, opponentOf(setup), setup.level));
            }
          : undefined
      }
      onVsChange={(vs) => router.push(practiceSetupHref({ ...setup, vs }))}
      onLevelChange={onLevelChange}
      prefs={prefs}
      onPrefsChange={onPrefsChange}
    />
  );
}

/**
 * A match started without a seed gets a random one, written into the URL so
 * a reload or a shared link replays the same match.
 */
function PickSeed({ query }: { query: string }) {
  const router = useRouter();
  useEffect(() => {
    const params = new URLSearchParams({ seed: String(randomSeed()) });
    for (const [key, value] of new URLSearchParams(query)) {
      if (key !== "seed") params.append(key, value);
    }
    router.replace(`/practice?${params}`);
  }, [query, router]);
  return <PracticeLoading />;
}

/** Holds the page while the match is set up. */
export function PracticeLoading() {
  return (
    <main className={styles.message} aria-busy="true">
      <p className={styles.muted}>Setting up the table…</p>
    </main>
  );
}

function InvalidSetup({ reason }: { reason: string }) {
  return (
    <main className={styles.message}>
      <h1 className={styles.title}>Can&apos;t start this match</h1>
      <p role="alert">{reason}</p>
      <div className={styles.actions}>
        <Link href="/practice" className={styles.primary}>
          New practice match
        </Link>
        <Link href="/" className={styles.secondary}>
          Home
        </Link>
      </div>
    </main>
  );
}
