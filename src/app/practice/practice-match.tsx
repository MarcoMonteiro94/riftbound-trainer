"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { BotLevel } from "@/lib/sim/ai";
import { deckListToConfig, getCardCatalog, resolveCardArtMap } from "@/lib/sim/cards";
import { DEFAULT_PRACTICE_DECKS, readActiveMatch, type SavedPracticeDeck } from "@/lib/sim/client";
import type { SeatCosmetics } from "@/lib/cosmetics";
import { isLocalDeckId, useLocalDecks } from "@/app/decks/local-deck";
import { PersistenceNotice } from "@/app/decks/persistence-notice";
import { writeEquippedDeck } from "@/app/play/equipped-deck";
import { PLAY_FORMAT_STORAGE_KEY, parsePlayFormat } from "@/app/play/play-model";
import { navigateTo, replaceTo } from "@/lib/offline/navigation";
import { PracticeSkeleton } from "@/components/states/Skeletons";
import { DEFAULT_HOT_SEAT_PREFS, type HotSeatPrefs } from "./practice-controls";
import { practiceMatchKey } from "./practice-persistence";
import { PracticeSession } from "./practice-session";
import {
  BOT_LEVEL_CHANGE_EVENT,
  SKIP_ANIMATION_CHANGE_EVENT,
  opponentOf,
  parsePracticeParams,
  practiceHref,
  practiceSetupHref,
  NEW_MATCH_PARAM,
  randomSeed,
  storeBotLevel,
  storeSkipAnimation,
  storedBotLevel,
  storedSkipAnimation,
  withStoredLevel,
  type PracticeSetup,
} from "./practice-params";
import styles from "./practice.module.css";

interface SavedDeckProps {
  readonly savedDecks: readonly SavedPracticeDeck[];
  readonly savedDecksUnavailable: boolean;
  readonly viewerCosmetics?: SeatCosmetics;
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

/** The saved "Skip animation" choice, read after hydration (false on the server). */
function useStoredSkipAnimation(): boolean {
  return useSyncExternalStore(
    (notify) => {
      window.addEventListener(SKIP_ANIMATION_CHANGE_EVENT, notify);
      window.addEventListener("storage", notify);
      return () => {
        window.removeEventListener(SKIP_ANIMATION_CHANGE_EVENT, notify);
        window.removeEventListener("storage", notify);
      };
    },
    storedSkipAnimation,
    () => false,
  );
}

const subscribeHydration = () => () => {};
const isHydratedOnClient = () => true;
const isHydratedOnServer = () => false;

/**
 * Offline the cached `/practice` HTML has no query string, while the browser
 * URL may carry `?seed=...`: during offline hydration render the skeleton (the
 * cached no-query markup) and only read the query after mount (#997, #1026).
 * If the service worker served a query response streamed with the match table
 * instead, hydrate that markup so the client tree matches the server.
 */
export function PracticeMatch(props: SavedDeckProps) {
  const hydrated = useSyncExternalStore(subscribeHydration, isHydratedOnClient, isHydratedOnServer);
  const offlineClient = typeof window !== "undefined" && navigator.onLine === false;
  if (offlineClient && !hydrated) {
    const streamedMatch =
      typeof document !== "undefined" && document.querySelector('[data-testid="match-table"]');
    if (streamedMatch === null) return <PracticeSkeleton />;
  }
  return <PracticeMatchClient {...props} />;
}

function PracticeMatchClient({
  savedDecks,
  savedDecksUnavailable,
  viewerCosmetics,
}: SavedDeckProps) {
  const searchParams = useSearchParams();
  const localDecks = useLocalDecks();
  const localSavedDecks = useMemo<SavedPracticeDeck[]>(() => {
    const catalog = getCardCatalog();
    return (localDecks ?? []).flatMap((deck) => {
      try {
        const { config, defs, unscriptedCount } = deckListToConfig(deck.list, catalog);
        const resolvedArts =
          deck.cardArts === undefined ? undefined : resolveCardArtMap(deck.cardArts, catalog);
        return [
          {
            id: deck.id,
            name: deck.name,
            list: config,
            source: deck.list,
            defs,
            unscriptedCount,
            ...(resolvedArts === undefined || Object.keys(resolvedArts).length === 0
              ? {}
              : { cardArts: resolvedArts }),
          },
        ];
      } catch {
        return [];
      }
    });
  }, [localDecks]);
  const allSavedDecks = useMemo(
    () => [...savedDecks, ...localSavedDecks],
    [savedDecks, localSavedDecks],
  );
  const params = useMemo(
    () => parsePracticeParams(searchParams, allSavedDecks),
    [searchParams, allSavedDecks],
  );
  // Above the keyed table: the hot-seat preferences survive a new seed or deck.
  // The bot speed is read straight from localStorage so a reload restores it
  // without an effect syncing state (#276).
  const [prefs, setPrefs] = useState(DEFAULT_HOT_SEAT_PREFS);
  const storedSkip = useStoredSkipAnimation();
  const effectivePrefs: HotSeatPrefs = { ...prefs, skipBotDelay: storedSkip };
  const changePrefs = (next: HotSeatPrefs) => {
    if (next.skipBotDelay !== storedSkip) storeSkipAnimation(next.skipBotDelay);
    setPrefs(next);
  };
  const storedLevel = useStoredBotLevel();
  const urlLevel = params.kind === "seed" || params.kind === "scenario" ? params.level : undefined;
  const router = useRouter();
  useEffect(() => {
    if (urlLevel) storeBotLevel(urlLevel);
  }, [urlLevel]);
  const queriesLocal = (["p1", "p2"] as const).some((seat) => {
    const id = searchParams.get(seat);
    return id !== null && isLocalDeckId(id);
  });

  if (queriesLocal && localDecks === null) return <PracticeSkeleton />;
  if (params.kind === "missing-seed") return <PickSeed query={searchParams.toString()} />;
  if (params.kind === "invalid") {
    if (savedDecksUnavailable && params.reason.startsWith("Unknown deck")) {
      return <PracticeUnavailable />;
    }
    return <InvalidSetup reason={params.reason} />;
  }
  const setup = withStoredLevel(params, storedLevel);
  const selectLevel = (level: BotLevel) => {
    storeBotLevel(level);
    navigateTo(router, practiceSetupHref({ ...setup, level }));
  };
  // One match per setup: a new seed or scenario remounts the table with a new
  // controller; anything else (a hash change, a re-render, a new level) keeps the match.
  const key = practiceMatchKey(setup);
  return (
    <PracticeTable
      key={key}
      setup={setup}
      prefs={effectivePrefs}
      onPrefsChange={changePrefs}
      onLevelChange={selectLevel}
      savedDecks={allSavedDecks}
      savedDecksUnavailable={savedDecksUnavailable}
      viewerCosmetics={viewerCosmetics}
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
  viewerCosmetics,
}: SavedDeckProps & {
  setup: PracticeSetup;
  prefs: HotSeatPrefs;
  onPrefsChange: (prefs: HotSeatPrefs) => void;
  onLevelChange: (level: BotLevel) => void;
}) {
  const router = useRouter();
  const decks = (setup.kind === "seed" ? setup.decks : undefined) ?? DEFAULT_PRACTICE_DECKS;
  const level = setup.level;
  const interactive = setup.kind === "seed" ? setup.setup : undefined;
  return (
    <PracticeSession
      setup={setup}
      savedDecks={savedDecks}
      savedDecksUnavailable={savedDecksUnavailable}
      viewerCosmetics={viewerCosmetics}
      onNewGame={() =>
        navigateTo(
          router,
          practiceHref(
            randomSeed(),
            decks,
            opponentOf(setup),
            level,
            setup.kind === "seed" ? setup.first : undefined,
            interactive,
            setup.kind === "seed" ? setup.bestOf : undefined,
          ),
        )
      }
      onDecksChange={
        setup.kind === "seed"
          ? (next) => {
              if (next.p1 !== decks.p1) writeEquippedDeck(next.p1);
              navigateTo(
                router,
                practiceHref(
                  setup.seed,
                  next,
                  opponentOf(setup),
                  setup.level,
                  setup.first,
                  setup.setup,
                  setup.bestOf,
                ),
              );
            }
          : undefined
      }
      onVsChange={(vs) => navigateTo(router, practiceSetupHref({ ...setup, vs }))}
      onLevelChange={onLevelChange}
      prefs={prefs}
      onPrefsChange={onPrefsChange}
    />
  );
}

function storedFormat() {
  try {
    return parsePlayFormat(window.localStorage.getItem(PLAY_FORMAT_STORAGE_KEY));
  } catch {
    return parsePlayFormat(null);
  }
}

/**
 * A match started without a seed gets a random one, written into the URL so
 * a reload or a shared link replays the same match.
 */
function PickSeed({ query }: { query: string }) {
  const router = useRouter();
  useEffect(() => {
    // A bare `/practice` reopens the match in progress (#600); any query asks for a new one.
    const active = query === "" ? readActiveMatch() : null;
    if (active) {
      replaceTo(router, active.href);
      return;
    }
    const params = new URLSearchParams({ seed: String(randomSeed()) });
    for (const [key, value] of new URLSearchParams(query)) {
      if (key !== "seed" && key !== NEW_MATCH_PARAM) params.append(key, value);
    }
    // A new match against the bot is played as chosen on Play (#1498). A link
    // with a seed says it itself, so shared and saved matches stay as they were.
    const bot = !params.has("scenario") && (params.get("vs") ?? "bot") !== "hotseat";
    if (bot && !params.has("bestOf") && storedFormat() === "bo3") params.set("bestOf", "3");
    replaceTo(router, `/practice?${params}`);
  }, [query, router]);
  return <PracticeSkeleton />;
}

/** Moves focus to the error heading so keyboard and screen-reader users hear the reason (#913). */
function useErrorHeading() {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  return heading;
}

export function PracticeUnavailable() {
  const heading = useErrorHeading();
  return (
    <main className={styles.message}>
      <h1 ref={heading} tabIndex={-1} className={styles.title}>
        Can&apos;t load this saved deck
      </h1>
      <PersistenceNotice testId="practice-decks-unavailable" />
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

export function InvalidSetup({ reason }: { reason: string }) {
  const heading = useErrorHeading();
  return (
    <main className={styles.message}>
      <h1 ref={heading} tabIndex={-1} className={styles.title}>
        Can&apos;t start this match
      </h1>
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
