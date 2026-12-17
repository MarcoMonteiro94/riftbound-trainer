"use client";

/**
 * Hub: "Continue match" for the practice match in progress and the last
 * finished matches, kept locally (#600). Reads localStorage after hydration.
 */

import Link from "next/link";
import { useSyncExternalStore } from "react";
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
import { isBotLevel } from "@/lib/sim/ai";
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

function levelText(level: string | undefined): string {
  return level && isBotLevel(level) ? `Bot · ${botLevelLabel(level)}` : "Bot";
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

export function MatchHistory() {
  // Parse from the raw text so the snapshot stays referentially stable.
  const activeText = useStoreText(ACTIVE_MATCH_KEY);
  const resultsText = useStoreText(MATCH_RESULTS_KEY);
  const active: ActiveMatch | null = activeText === null ? null : readActiveMatch();
  const results = resultsText === null ? [] : readMatchResults().slice(0, HUB_RESULT_COUNT);
  const live = active;
  if (!live && results.length === 0) return null;

  return (
    <section className={styles.panel} aria-labelledby="history-title" data-testid="match-history">
      {live && (
        <div className={styles.continue} data-testid="continue-match">
          <div className={styles.copy}>
            <p className={styles.overline}>Match in progress</p>
            <h2 id="history-title" className={styles.title}>
              {live.label}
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
            <h2 id={live ? undefined : "history-title"} className={styles.recentTitle}>
              Recent matches
            </h2>
            <button type="button" className={styles.textButton} onClick={() => clearMatchResults()}>
              Clear history
            </button>
          </div>
          <ul className={styles.list}>
            {results.map((result) => (
              <li key={result.id} className={styles.row} data-testid="recent-match">
                <span
                  className={`${styles.badge} ${result.winner === "p1" ? styles.win : styles.loss}`}
                >
                  {resultTitle(result)}
                </span>
                <span className={styles.rowCopy}>
                  <span className={styles.rowName}>
                    {result.label} vs {result.opponent}
                  </span>
                  <span className={styles.rowMeta}>
                    {result.vs === "bot" ? levelText(result.level) : "Hot-seat"} · {result.turns}{" "}
                    turns · {reasonText(result)} · {dateText(result.endedAt)}
                  </span>
                </span>
                <span className={styles.rowActions}>
                  <Link href={rematchHref(result.href)} className={styles.outline}>
                    <RotateCcw aria-hidden="true" size={14} />
                    Rematch
                  </Link>
                  <button
                    type="button"
                    className={styles.iconButton}
                    aria-label={`Delete match ${result.label} vs ${result.opponent}`}
                    onClick={() => deleteMatchResult(result.id)}
                  >
                    <Trash2 aria-hidden="true" size={16} />
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
