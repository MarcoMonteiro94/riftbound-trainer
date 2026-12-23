"use client";

/**
 * Hub: "Continue match" for the practice match in progress and the last
 * finished matches, kept locally (#600). Reads localStorage after hydration.
 */

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { Play, RotateCcw, Trash2 } from "lucide-react";
import {
  MATCH_STORE_CHANGE_EVENT,
  ACTIVE_MATCH_KEY,
  MATCH_RESULTS_KEY,
  clearMatchResults,
  deleteMatchResult,
  readActiveMatch,
  readMatchResults,
  type ActiveMatch,
  type MatchResult,
} from "@/lib/sim/client/match-store";
import { botLevelLabel, rematchHref } from "@/app/practice/practice-params";
import { listTrainingReplays } from "@/lib/offline/replays";
import { isBotLevel } from "@/lib/sim/ai";
import { trainingReplayPath } from "@/app/you/you-data";
import styles from "./match-history.module.css";

/** How many finished matches the hub lists. */
export const HUB_RESULT_COUNT = 5;

function subscribe(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === ACTIVE_MATCH_KEY || event.key === MATCH_RESULTS_KEY) {
      onChange();
    }
  };
  window.addEventListener(MATCH_STORE_CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(MATCH_STORE_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/** The raw storage text is the snapshot: stable between reads, so `useSyncExternalStore` is happy. */
function rawSnapshot(key: string): () => string | null {
  return () => {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  };
}

function useStoreText(key: string): string | null {
  return useSyncExternalStore(subscribe, rawSnapshot(key), () => null);
}

/** Partidas cujo replay ficou guardado neste navegador (#1425). */
function useSavedReplays(): ReadonlySet<string> {
  const [ids, setIds] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    let live = true;
    const refresh = () => {
      void listTrainingReplays().then((list) => {
        if (live) setIds(new Set(list));
      });
    };
    refresh();
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === ACTIVE_MATCH_KEY || event.key === MATCH_RESULTS_KEY) {
        refresh();
      }
    };
    window.addEventListener(MATCH_STORE_CHANGE_EVENT, refresh);
    window.addEventListener("storage", onStorage);
    return () => {
      live = false;
      window.removeEventListener(MATCH_STORE_CHANGE_EVENT, refresh);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return ids;
}

function levelText(level: string | undefined): string {
  return level && isBotLevel(level) ? `Bot · ${botLevelLabel(level)}` : "Bot";
}

/**
 * #666: the player's side without the seed. Saves from before #666 carry only
 * the header label ("Annie · Seed 3"): the seed is cut off it.
 */
/** #666: a match ended in the mulligan (turn 0) reads as such, not "0 turns". */
function turnsText(turns: number): string {
  if (turns === 0) return "Before turn 1";
  return turns === 1 ? "1 turn" : `${turns} turns`;
}

export function deckTitle(match: { readonly deck?: string; readonly label: string }): string {
  return match.deck ?? match.label.replace(/ · Seed -?\d+$/, "");
}

function resultTitle(result: MatchResult): string {
  if (result.vs === "bot") return result.winner === "p1" ? "Won" : "Lost";
  return result.winner === "p1" ? "Player 1 won" : "Player 2 won";
}

function reasonText(result: MatchResult): string {
  return result.reason === "concede" ? "Conceded" : "Victory Score";
}

function dateText(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function MatchHistory({
  showFullHistory = true,
  empty = null,
}: {
  readonly showFullHistory?: boolean;
  /** What stands in when there is nothing to list. */
  readonly empty?: ReactNode;
}) {
  // Parse from the raw text so the snapshot stays referentially stable.
  const activeText = useStoreText(ACTIVE_MATCH_KEY);
  const resultsText = useStoreText(MATCH_RESULTS_KEY);
  const savedReplays = useSavedReplays();
  const active: ActiveMatch | null = activeText === null ? null : readActiveMatch();
  const results = resultsText === null ? [] : readMatchResults().slice(0, HUB_RESULT_COUNT);
  const live = active;
  if (!live && results.length === 0) return empty;

  return (
    <section className={styles.panel} aria-labelledby="history-title" data-testid="match-history">
      {live && (
        <div className={styles.continue} data-testid="continue-match">
          <div className={styles.copy}>
            <p className={styles.overline}>Local practice · Match in progress</p>
            <h2 id="history-title" className={styles.title}>
              {deckTitle(live)}
            </h2>
            <p className={styles.meta}>
              {live.vs === "bot" ? levelText(live.level) : "Hot-seat"} · Turn {live.turn}
            </p>
          </div>
          <Link href={live.href} className={styles.outline} data-testid="continue-cta">
            <Play aria-hidden="true" size={16} />
            Continue match
          </Link>
        </div>
      )}
      {results.length > 0 && (
        <div className={styles.recent} data-testid="recent-matches">
          <div className={styles.recentHead}>
            <div>
              <p className={styles.overline}>Local practice history</p>
              <h2 id={live ? undefined : "history-title"} className={styles.recentTitle}>
                Recent matches
              </h2>
            </div>
            <button type="button" className={styles.textButton} onClick={() => clearMatchResults()}>
              Clear history
            </button>
          </div>
          <ul className={styles.list}>
            {results.map((result) => {
              const matchup = `${deckTitle(result)} vs ${result.opponent}`;
              return (
                <li key={result.id} className={styles.row} data-testid="recent-match">
                  <span
                    className={`${styles.badge} ${result.winner === "p1" ? styles.win : styles.loss}`}
                  >
                    {resultTitle(result)}
                  </span>
                  <span className={styles.rowCopy}>
                    <span className={styles.rowName} data-testid="recent-match-title">
                      {matchup}
                    </span>
                    <span className={styles.rowMeta}>
                      {result.vs === "bot" ? levelText(result.level) : "Hot-seat"} ·{" "}
                      {turnsText(result.turns)} · {reasonText(result)} · {dateText(result.endedAt)}
                      <span className={styles.rowSeed} data-testid="recent-match-seed">
                        Seed {result.seed}
                      </span>
                    </span>
                  </span>
                  <span className={styles.rowActions}>
                    {savedReplays.has(result.id) ? (
                      <Link
                        href={trainingReplayPath(result.id)}
                        className={styles.outline}
                        aria-label={`Watch replay: ${matchup}`}
                        data-testid="recent-watch-replay"
                      >
                        <Play aria-hidden="true" size={14} />
                        Watch replay
                      </Link>
                    ) : null}
                    <Link
                      href={rematchHref(result.href)}
                      className={styles.outline}
                      aria-label={`Rematch: ${matchup}`}
                      title="Same decks, new shuffle"
                    >
                      <RotateCcw aria-hidden="true" size={14} />
                      Rematch
                    </Link>
                    <button
                      type="button"
                      className={styles.iconButton}
                      aria-label={`Delete match ${matchup}`}
                      onClick={() => deleteMatchResult(result.id)}
                    >
                      <Trash2 aria-hidden="true" size={16} />
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <div className={styles.foot}>
        <p className={styles.localNote}>Local practice results stay on this device.</p>
        {showFullHistory ? (
          <Link href="/you" className={styles.outline} data-testid="match-history-full-link">
            Full match history
          </Link>
        ) : null}
      </div>
    </section>
  );
}
