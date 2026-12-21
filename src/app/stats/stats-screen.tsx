"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { isUnauthorizedError, loginPathForPage, redirectToLogin } from "@/lib/auth/client";
import type { GlobalStatsPayload } from "@/lib/stats/global";
import { fetchGlobalStats, isAbortError, type StatsFilters } from "./stats-data";
import { StatsBodySkeleton } from "./stats-skeleton";
import { StatsHeader, StatsView } from "./stats-view";
import styles from "./stats.module.css";

type LoadState =
  | { readonly kind: "loading" }
  | { readonly kind: "error" }
  | { readonly kind: "unauthorized" }
  | { readonly kind: "ready"; readonly data: GlobalStatsPayload };

export interface StatsScreenProps {
  readonly filters: StatsFilters;
}

const filtersKey = (filters: StatsFilters) =>
  `${filters.period}:${filters.mode}:${filters.season ?? ""}`;

/**
 * `/stats` (#1133): a página carrega os agregados públicos no cliente pela
 * API autenticada `/api/stats/global`, evitando a leitura DB no SSR (que
 * estourava o deadline de 4 s em produção). O servidor valida a sessão e os
 * filtros da URL antes de montar esta tela.
 */
export function StatsScreen({ filters }: StatsScreenProps) {
  return <StatsScreenInner key={filtersKey(filters)} filters={filters} />;
}

function StatsScreenInner({ filters }: StatsScreenProps) {
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const { period, mode, season } = filters;

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    fetchGlobalStats({ period, mode, season }, controller.signal)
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
  }, [attempt, mode, period, season]);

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
      <div className={styles.pageInner} data-testid="stats" data-state="loading">
        <StatsHeader />
        <StatsBodySkeleton />
      </div>
    );
  }

  if (state.kind === "unauthorized") {
    return (
      <div className={styles.pageInner} data-testid="stats" data-state="unauthorized">
        <StatsHeader />
        <section
          className={styles.errorState}
          role="alert"
          aria-labelledby="stats-session-expired-title"
          data-testid="stats-session-expired"
        >
          <h2 id="stats-session-expired-title" className={styles.errorTitle}>
            Your session has expired
          </h2>
          <p className={styles.muted}>Sign in again to see the global stats.</p>
          <div className={styles.errorActions}>
            <a href={loginPathForPage()} className="btn btn-primary" data-testid="stats-sign-in">
              Sign in
            </a>
          </div>
        </section>
      </div>
    );
  }

  if (state.kind === "error") {
    return (
      <div className={styles.pageInner} data-testid="stats" data-state="error">
        <StatsHeader />
        <section
          className={styles.errorState}
          role="alert"
          aria-labelledby="stats-error-title"
          data-testid="stats-error"
        >
          <h2 id="stats-error-title" className={styles.errorTitle}>
            Couldn&apos;t load global stats
          </h2>
          <p className={styles.muted}>
            The statistics are unavailable right now. Try again in a moment.
          </p>
          <div className={styles.errorActions}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={retry}
              data-testid="stats-retry"
            >
              Try again
            </button>
            <Link href="/" className="btn btn-secondary">
              Back to Home
            </Link>
          </div>
        </section>
      </div>
    );
  }

  return <StatsView data={state.data} />;
}
