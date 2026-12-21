"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { isUnauthorizedError, loginPathForPage, redirectToLogin } from "@/lib/auth/client";
import type { LeaderboardPayload } from "@/lib/leaderboard";
import { fetchLeaderboard, isAbortError, type LeaderboardFilters } from "./leaderboard-data";
import { LeaderboardBodySkeleton } from "./leaderboard-skeleton";
import { LeaderboardView } from "./leaderboard-view";
import styles from "./leaderboard.module.css";

type LoadState =
  | { readonly kind: "loading" }
  | { readonly kind: "error" }
  | { readonly kind: "unauthorized" }
  | { readonly kind: "ready"; readonly data: LeaderboardPayload };

export interface LeaderboardScreenProps {
  readonly filters: LeaderboardFilters;
}

const filtersKey = (filters: LeaderboardFilters) => `${filters.season}:${filters.limit}`;

/**
 * `/leaderboard` (#1133): a página carrega o ranking Ranked no cliente pela
 * API autenticada `/api/leaderboard`, evitando a leitura DB no SSR (que
 * estourava o deadline de 4 s em produção). O servidor valida a sessão e a
 * temporada da URL antes de montar esta tela.
 */
export function LeaderboardScreen({ filters }: LeaderboardScreenProps) {
  return <LeaderboardScreenInner key={filtersKey(filters)} filters={filters} />;
}

function StaticHeader() {
  return (
    <header className={styles.head}>
      <div className={styles.headCopy}>
        <p className={`overline ${styles.kicker}`}>Ranked</p>
        <h1 className={styles.title}>Leaderboard</h1>
      </div>
    </header>
  );
}

function LeaderboardScreenInner({ filters }: LeaderboardScreenProps) {
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const { season, limit } = filters;

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    fetchLeaderboard({ season, limit }, controller.signal)
      .then((data) => {
        if (!active) return;
        setState({ kind: "ready", data });
      })
      .catch((error: unknown) => {
        if (!active || isAbortError(error)) return;
        if (isUnauthorizedError(error)) {
          setState({ kind: "unauthorized" });
          return;
        }
        setState({ kind: "error" });
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [attempt, limit, season]);

  useEffect(() => {
    if (state.kind !== "unauthorized") return;
    redirectToLogin();
  }, [state.kind]);

  const retry = useCallback(() => {
    setState({ kind: "loading" });
    setAttempt((value) => value + 1);
  }, []);

  if (state.kind === "loading") {
    return (
      <div className={styles.pageInner} data-testid="leaderboard" data-state="loading">
        <StaticHeader />
        <LeaderboardBodySkeleton />
      </div>
    );
  }

  if (state.kind === "unauthorized") {
    return (
      <div className={styles.pageInner} data-testid="leaderboard" data-state="unauthorized">
        <StaticHeader />
        <section
          className={styles.errorState}
          role="alert"
          aria-labelledby="leaderboard-session-expired-title"
          data-testid="leaderboard-session-expired"
        >
          <h2 id="leaderboard-session-expired-title" className={styles.errorTitle}>
            Your session has expired
          </h2>
          <p className={styles.muted}>Sign in again to see the ranked leaderboard.</p>
          <div className={styles.errorActions}>
            <a
              href={loginPathForPage()}
              className="btn btn-primary"
              data-testid="leaderboard-sign-in"
            >
              Sign in
            </a>
          </div>
        </section>
      </div>
    );
  }

  if (state.kind === "error") {
    return (
      <div className={styles.pageInner} data-testid="leaderboard" data-state="error">
        <StaticHeader />
        <section
          className={styles.errorState}
          role="alert"
          aria-labelledby="leaderboard-error-title"
          data-testid="leaderboard-error"
        >
          <h2 id="leaderboard-error-title" className={styles.errorTitle}>
            Couldn&apos;t load the leaderboard
          </h2>
          <p className={styles.muted}>
            The rankings are unavailable right now. Try again in a moment.
          </p>
          <div className={styles.errorActions}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={retry}
              data-testid="leaderboard-retry"
            >
              Try again
            </button>
            <Link href="/online" className="btn btn-secondary">
              Back to Play online
            </Link>
          </div>
        </section>
      </div>
    );
  }

  return <LeaderboardView data={state.data} />;
}
