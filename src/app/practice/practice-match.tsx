"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { DEFAULT_PRACTICE_DECKS, type SavedPracticeDeck } from "@/lib/sim/client";
import { writeEquippedDeck } from "@/app/play/equipped-deck";
import { DEFAULT_HOT_SEAT_PREFS, type HotSeatPrefs } from "./practice-controls";
import { PracticeSession } from "./practice-session";
import {
  opponentOf,
  parsePracticeParams,
  practiceHref,
  randomSeed,
  type PracticeOpponent,
  type PracticeSetup,
} from "./practice-params";
import styles from "./practice.module.css";

interface SavedDeckProps {
  readonly savedDecks: readonly SavedPracticeDeck[];
  readonly savedDecksUnavailable: boolean;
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

  if (params.kind === "missing-seed") return <PickSeed query={searchParams.toString()} />;
  if (params.kind === "invalid") return <InvalidSetup reason={params.reason} />;
  // One match per setup: a new seed or scenario remounts the table with a new
  // controller; anything else (a hash change, a re-render) keeps the match.
  const key =
    params.kind === "seed"
      ? `seed:${params.seed}:${opponentOf(params)}:${(params.decks ?? DEFAULT_PRACTICE_DECKS).p1}:${(params.decks ?? DEFAULT_PRACTICE_DECKS).p2}`
      : `scenario:${params.id}:${opponentOf(params)}`;
  return (
    <PracticeTable
      key={key}
      setup={params}
      prefs={prefs}
      onPrefsChange={setPrefs}
      savedDecks={savedDecks}
      savedDecksUnavailable={savedDecksUnavailable}
    />
  );
}

function PracticeTable({
  setup,
  prefs,
  onPrefsChange,
  savedDecks,
  savedDecksUnavailable,
}: SavedDeckProps & {
  setup: PracticeSetup;
  prefs: HotSeatPrefs;
  onPrefsChange: (prefs: HotSeatPrefs) => void;
}) {
  const router = useRouter();
  const decks = (setup.kind === "seed" ? setup.decks : undefined) ?? DEFAULT_PRACTICE_DECKS;
  return (
    <PracticeSession
      setup={setup}
      savedDecks={savedDecks}
      savedDecksUnavailable={savedDecksUnavailable}
      onNewGame={() => router.push(practiceHref(randomSeed(), decks, opponentOf(setup)))}
      onDecksChange={
        setup.kind === "seed"
          ? (next) => {
              if (next.p1 !== decks.p1) writeEquippedDeck(next.p1);
              router.push(practiceHref(setup.seed, next, opponentOf(setup)));
            }
          : undefined
      }
      onVsChange={(vs) => router.push(vsHref(setup, vs))}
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

/** The same match against the other opponent: same seed or scenario, same decks. */
function vsHref(setup: PracticeSetup, vs: PracticeOpponent): string {
  if (setup.kind === "seed") return practiceHref(setup.seed, setup.decks, vs);
  return `/practice?scenario=${encodeURIComponent(setup.id)}&vs=${vs}`;
}
