"use client";

import { ArrowLeft, Swords, Trophy } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { isUnauthorizedError, loginPathForPage, redirectToLogin } from "@/lib/auth/client";
import {
  YouApiError,
  deckSourceLabel,
  fetchUserMatchDetail,
  formatIsoUtcDateTime,
  formatMatchDuration,
  formatRatingDelta,
  isAbortError,
  modeLabel,
  reasonLabel,
  resultLabel,
  type UserMatchDetail,
} from "../../you-data";
import { MatchDetailBodySkeleton } from "../../you-skeleton";
import styles from "../../you.module.css";

type DetailState =
  | { readonly kind: "loading" }
  | { readonly kind: "not-found" }
  | { readonly kind: "error" }
  | { readonly kind: "unauthorized" }
  | { readonly kind: "ready"; readonly detail: UserMatchDetail };

export interface YouMatchDetailProps {
  readonly matchId: string;
}

function opponentName(detail: UserMatchDetail): string {
  const name = detail.opponent.displayName.trim();
  return name === "" ? "Player" : name;
}

export function YouMatchDetail({ matchId }: YouMatchDetailProps) {
  return <YouMatchDetailInner key={matchId} matchId={matchId} />;
}

function YouMatchDetailInner({ matchId }: YouMatchDetailProps) {
  const [state, setState] = useState<DetailState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    fetchUserMatchDetail(matchId, controller.signal)
      .then((detail) => {
        if (!active) return;
        setState({ kind: "ready", detail });
      })
      .catch((error: unknown) => {
        if (!active || isAbortError(error)) return;
        if (isUnauthorizedError(error)) {
          setState({ kind: "unauthorized" });
          return;
        }
        if (error instanceof YouApiError && error.status === 404) {
          setState({ kind: "not-found" });
          return;
        }
        setState({ kind: "error" });
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [attempt, matchId]);

  useEffect(() => {
    if (state.kind !== "unauthorized") return;
    redirectToLogin();
  }, [state.kind]);

  const retry = useCallback(() => {
    setState({ kind: "loading" });
    setAttempt((value) => value + 1);
  }, []);

  return (
    <div className={styles.pageInner} data-testid="you-match-detail" data-state={state.kind}>
      <header className={styles.head}>
        <div className={styles.headCopy}>
          <Link href="/you" className={styles.backLink} data-testid="you-match-back">
            <ArrowLeft aria-hidden="true" size={15} strokeWidth={1.8} />
            Back to your stats
          </Link>
          <p className={`overline ${styles.kicker}`}>Match detail</p>
          <h1 className={styles.title}>Match detail</h1>
          <p className={styles.lede}>
            Outcome, timing, deck summaries and Ranked rating change for this match. Times are shown
            in UTC.
          </p>
        </div>
      </header>

      {state.kind === "loading" ? <MatchDetailBodySkeleton /> : null}

      {state.kind === "not-found" ? (
        <section className={styles.errorState} data-testid="you-match-not-found">
          <h2 className={styles.errorTitle}>Match not found</h2>
          <p className={styles.muted}>
            This match doesn&apos;t exist or isn&apos;t part of your match history.
          </p>
          <Link href="/you" className="btn btn-secondary" data-testid="you-match-not-found-back">
            Back to your stats
          </Link>
        </section>
      ) : null}

      {state.kind === "unauthorized" ? (
        <section className={styles.errorState} role="alert" data-testid="you-match-session-expired">
          <h2 className={styles.errorTitle}>Your session has expired</h2>
          <p className={styles.muted}>Sign in again to see this match.</p>
          <div className={styles.errorActions}>
            <a
              href={loginPathForPage()}
              className="btn btn-primary"
              data-testid="you-match-sign-in"
            >
              Sign in
            </a>
          </div>
        </section>
      ) : null}

      {state.kind === "error" ? (
        <section className={styles.errorState} role="alert" data-testid="you-match-error">
          <h2 className={styles.errorTitle}>Couldn&apos;t load this match</h2>
          <p className={styles.muted}>
            The match details are unavailable right now. Try again in a moment.
          </p>
          <div className={styles.errorActions}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={retry}
              data-testid="you-match-retry"
            >
              Try again
            </button>
            <Link href="/you" className="btn btn-secondary">
              Back to your stats
            </Link>
          </div>
        </section>
      ) : null}

      {state.kind === "ready" ? <MatchDetailContent detail={state.detail} /> : null}
    </div>
  );
}

function MatchDetailContent({ detail }: { readonly detail: UserMatchDetail }) {
  const opponent = opponentName(detail);
  const won = detail.result === "win";
  const ratings = detail.ratings;
  const opponentDelta = ratings !== null ? ratings.opponent.after - ratings.opponent.before : null;

  return (
    <>
      <section
        className={styles.detailPanel}
        aria-labelledby="match-result-title"
        data-testid="you-match-result-panel"
      >
        <h2 id="match-result-title" className={styles.sectionTitle}>
          Result
        </h2>
        <div className={styles.detailOutcome}>
          <span
            className={`chip ${won ? "chip-ok" : "chip-danger"}`}
            data-testid="you-match-detail-result"
          >
            {won ? (
              <Trophy aria-hidden="true" size={12} strokeWidth={1.9} />
            ) : (
              <Swords aria-hidden="true" size={12} strokeWidth={1.9} />
            )}
            {resultLabel(detail.result)}
          </span>
          <p className={styles.detailHeadline}>
            {resultLabel(detail.result)} vs {opponent}
          </p>
          <span className="chip chip-muted" data-testid="you-match-detail-mode">
            {modeLabel(detail.mode)}
          </span>
        </div>
        <dl className={styles.detailGrid}>
          <div>
            <dt>Mode</dt>
            <dd>{modeLabel(detail.mode)}</dd>
          </div>
          <div>
            <dt>Reason</dt>
            <dd data-testid="you-match-detail-reason">{reasonLabel(detail.reason)}</dd>
          </div>
          <div>
            <dt>Duration</dt>
            <dd data-testid="you-match-detail-duration">
              {formatMatchDuration(detail.durationMs)}
            </dd>
          </div>
          <div>
            <dt>Started (UTC)</dt>
            <dd data-testid="you-match-detail-started">{formatIsoUtcDateTime(detail.startedAt)}</dd>
          </div>
          <div>
            <dt>Finished (UTC)</dt>
            <dd data-testid="you-match-detail-finished">
              {formatIsoUtcDateTime(detail.finishedAt)}
            </dd>
          </div>
          <div>
            <dt>Season (UTC)</dt>
            <dd data-testid="you-match-detail-season">{detail.season}</dd>
          </div>
        </dl>
      </section>

      {detail.mode === "ranked" ? (
        <section
          className={styles.detailPanel}
          aria-labelledby="match-ratings-title"
          data-testid="you-match-ratings"
        >
          <h2 id="match-ratings-title" className={styles.sectionTitle}>
            Ratings
          </h2>
          {ratings !== null ? (
            <dl className={styles.ratingGrid}>
              <div className={styles.ratingCard}>
                <dt>Your rating</dt>
                <dd data-testid="you-match-detail-your-rating">
                  {ratings.you.before} → {ratings.you.after}
                </dd>
                <span
                  className={
                    ratings.you.after - ratings.you.before > 0
                      ? styles.deltaUp
                      : ratings.you.after - ratings.you.before < 0
                        ? styles.deltaDown
                        : styles.deltaNone
                  }
                  data-testid="you-match-detail-your-delta"
                >
                  {formatRatingDelta(ratings.you.after - ratings.you.before)}
                </span>
              </div>
              <div className={styles.ratingCard}>
                <dt>Opponent rating</dt>
                <dd data-testid="you-match-detail-opponent-rating">
                  {ratings.opponent.before} → {ratings.opponent.after}
                </dd>
                {opponentDelta === null ? null : (
                  <span
                    className={
                      opponentDelta > 0
                        ? styles.deltaUp
                        : opponentDelta < 0
                          ? styles.deltaDown
                          : styles.deltaNone
                    }
                  >
                    {formatRatingDelta(opponentDelta)}
                  </span>
                )}
              </div>
            </dl>
          ) : (
            <p className={styles.muted} data-testid="you-match-detail-rating-fallback">
              Rating change: {formatRatingDelta(detail.ratingDelta)}
            </p>
          )}
        </section>
      ) : null}

      <section className={styles.section} aria-labelledby="match-decks-title">
        <h2 id="match-decks-title" className={styles.sectionTitle}>
          Decks
        </h2>
        <div className={styles.detailDecks}>
          <article className={styles.detailDeckCard} data-testid="you-match-detail-your-deck">
            <h3 className={styles.deckHeading}>Your deck</h3>
            <p className={styles.detailDeckName}>{detail.yourDeck.name}</p>
            <dl className={styles.deckMeta}>
              <div>
                <dt>Legend</dt>
                <dd>{detail.yourDeck.legend}</dd>
              </div>
              <div>
                <dt>Champion</dt>
                <dd>{detail.yourDeck.champion}</dd>
              </div>
              {detail.yourDeck.source === undefined ? null : (
                <div>
                  <dt>Source</dt>
                  <dd>{deckSourceLabel(detail.yourDeck.source)}</dd>
                </div>
              )}
            </dl>
          </article>
          <article className={styles.detailDeckCard} data-testid="you-match-detail-opponent-deck">
            <h3 className={styles.deckHeading}>Opponent deck</h3>
            <p className={styles.detailDeckName}>{detail.opponentDeck.name}</p>
            <dl className={styles.deckMeta}>
              <div>
                <dt>Legend</dt>
                <dd>{detail.opponentDeck.legend}</dd>
              </div>
              <div>
                <dt>Champion</dt>
                <dd>{detail.opponentDeck.champion}</dd>
              </div>
            </dl>
          </article>
        </div>
        <p className={styles.footnote}>
          Only deck summaries are stored for both players. Opponent deck lists, hands and match logs
          are never shown here.
        </p>
      </section>

      <div className={styles.detailFoot}>
        <Link href="/you" className={styles.detailLink} data-testid="you-match-footer-back">
          <ArrowLeft aria-hidden="true" size={15} strokeWidth={1.8} />
          Back to your stats
        </Link>
      </div>
    </>
  );
}
