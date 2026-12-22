"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useIsOnline } from "@/components/offline/OfflineProvider";
import { isUnauthorizedError, loginPathForPage } from "@/lib/auth/client";
import type { MetaLegendDetail, MetaOverview } from "@/lib/stats/meta-contract";
import { mostPlayedLegend, tierRows, type MetaTierSortKey } from "@/lib/stats/meta-math";
import {
  DEFAULT_META_FILTERS,
  MetaStatsApiError,
  fetchMetaLegendDetail,
  fetchMetaOverview,
  filtersHref,
  isAbortError,
  overviewFiltersKey,
  parseMetaStatsQueryParams,
  readCachedDetail,
  readCachedOverview,
  writeCachedDetail,
  writeCachedOverview,
  type MetaStatsFilters,
  type MetaTab,
} from "./stats-data";
import {
  LegendView,
  MatchupsView,
  MetaBadLegendBanner,
  MetaMessageState,
  MetaStatsBar,
  MetaStatsHeader,
  MetaOfflineBanner,
  MetaStatsSkeleton,
  TierListView,
  emptyStateTitle,
} from "./stats-view";
import styles from "./stats.module.css";

type LoadStatus = "loading" | "ready" | "error" | "unauthorized";

const cx = (...values: readonly (string | false | null | undefined)[]) =>
  values.filter(Boolean).join(" ");

export interface StatsScreenProps {
  readonly filters: MetaStatsFilters;
}

/**
 * `/stats` (meta stats, #1290): a página RSC valida sessão, beta e filtros da
 * URL; esta tela busca `/api/stats/meta` e `/api/stats/meta/legend`, mantém aba
 * e filtros na URL (voltar/avançar restaura), esmaece números antigos durante
 * a troca de filtro e guarda o último retrato para o estado offline.
 */
export function StatsScreen({ filters: initial }: StatsScreenProps) {
  const online = useIsOnline();
  const [filters, setFilters] = useState<MetaStatsFilters>(initial);
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [overview, setOverview] = useState<MetaOverview | null>(null);
  const [overviewKey, setOverviewKey] = useState<string | null>(null);
  const [offlineFallback, setOfflineFallback] = useState(false);
  const [slow, setSlow] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [detail, setDetail] = useState<MetaLegendDetail | null>(null);
  const [detailKey, setDetailKey] = useState<string | null>(null);
  const [detailErrorKey, setDetailErrorKey] = useState<string | null>(null);
  const [detailAttempt, setDetailAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<MetaTierSortKey>("games");

  const overviewRef = useRef<MetaOverview | null>(null);
  const overviewKeyRef = useRef<string | null>(null);
  const detailRef = useRef<MetaLegendDetail | null>(null);

  const applyOverview = useCallback((data: MetaOverview, key: string) => {
    overviewRef.current = data;
    overviewKeyRef.current = key;
    setOverview(data);
    setOverviewKey(key);
  }, []);

  const applyDetail = useCallback((data: MetaLegendDetail, key: string) => {
    detailRef.current = data;
    setDetail(data);
    setDetailKey(key);
  }, []);

  const { mode, period, season } = filters;
  const dataFilters = useMemo<MetaStatsFilters>(
    () => ({ ...DEFAULT_META_FILTERS, mode, period, season }),
    [mode, period, season],
  );
  const currentOverviewKey = overviewFiltersKey(dataFilters);

  const rows = useMemo(
    () => (overview === null ? [] : tierRows(overview.legends, overview.cells)),
    [overview],
  );
  const fallbackLegend = useMemo(() => mostPlayedLegend(rows)?.legend ?? null, [rows]);
  const explicitValid =
    filters.legend !== null && rows.some((row) => row.legend === filters.legend);
  const resolvedLegend =
    filters.legend === null ? fallbackLegend : explicitValid ? filters.legend : fallbackLegend;
  const invalidLegend =
    filters.legend !== null &&
    !explicitValid &&
    overview !== null &&
    overviewKey === currentOverviewKey &&
    rows.length > 0;
  const resolvedRow =
    resolvedLegend === null ? null : (rows.find((row) => row.legend === resolvedLegend) ?? null);
  const currentDetailKey =
    resolvedLegend === null ? null : `${currentOverviewKey}|${resolvedLegend}`;
  const displayDetail = detail !== null && detail.legend === resolvedLegend ? detail : null;
  const refreshing = overview !== null && overviewKey !== currentOverviewKey;
  const detailError = detailErrorKey !== null && detailErrorKey === currentDetailKey;
  const detailStale =
    filters.tab === "legend" &&
    displayDetail !== null &&
    currentDetailKey !== null &&
    detailKey !== currentDetailKey;
  const stale = refreshing || detailStale;
  const initialLoading = status === "loading" && overview === null;

  /* ---------- URL / history ---------- */
  const navigate = useCallback((next: MetaStatsFilters) => {
    setFilters(next);
    if (typeof window === "undefined") return;
    const href = filtersHref(next);
    const current = `${window.location.pathname}${window.location.search}`;
    if (href !== current) window.history.pushState(null, "", href);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const parsed = parseMetaStatsQueryParams(new URLSearchParams(window.location.search));
      if (parsed.ok) setFilters(parsed.value);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  /* ---------- initial loading slow notice ---------- */
  useEffect(() => {
    if (!initialLoading) return;
    const timer = window.setTimeout(() => setSlow(true), 2000);
    return () => window.clearTimeout(timer);
  }, [initialLoading]);

  /* ---------- overview fetch ---------- */
  useEffect(() => {
    let active = true;
    if (!online) {
      void Promise.resolve().then(() => {
        if (!active) return;
        const cached = readCachedOverview(dataFilters);
        if (cached !== null) {
          applyOverview(cached.data, currentOverviewKey);
          setStatus("ready");
          setOfflineFallback(true);
        } else if (overviewRef.current !== null) {
          setStatus(overviewKeyRef.current === currentOverviewKey ? "ready" : "error");
        } else {
          setStatus("error");
        }
      });
      return () => {
        active = false;
      };
    }

    const controller = new AbortController();
    const cachedNow = readCachedOverview(dataFilters);
    if (overviewRef.current === null && cachedNow === null) setStatus("loading");
    else setStatus("ready");
    const request =
      cachedNow !== null && overviewRef.current === null
        ? Promise.resolve(cachedNow.data)
        : fetchMetaOverview(dataFilters, controller.signal);
    request
      .then((data) => {
        if (!active) return;
        writeCachedOverview(dataFilters, data);
        applyOverview(data, currentOverviewKey);
        setStatus("ready");
        setOfflineFallback(false);
      })
      .catch((error: unknown) => {
        if (!active || isAbortError(error)) return;
        if (isUnauthorizedError(error)) {
          setStatus("unauthorized");
          return;
        }
        const cached = readCachedOverview(dataFilters);
        if (cached !== null && typeof navigator !== "undefined" && navigator.onLine === false) {
          applyOverview(cached.data, currentOverviewKey);
          setStatus("ready");
          setOfflineFallback(true);
          return;
        }
        setStatus("error");
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [dataFilters, currentOverviewKey, attempt, online, applyOverview]);

  /* ---------- legend detail fetch ---------- */
  const detailReady =
    filters.tab === "legend" &&
    status === "ready" &&
    overviewKey === currentOverviewKey &&
    resolvedLegend !== null;

  useEffect(() => {
    if (!detailReady || resolvedLegend === null) return;
    const key = `${currentOverviewKey}|${resolvedLegend}`;
    let active = true;
    if (!online) {
      void Promise.resolve().then(() => {
        if (!active) return;
        const cached = readCachedDetail(dataFilters, resolvedLegend);
        if (cached !== null) {
          applyDetail(cached.data, key);
          setDetailErrorKey(null);
        } else if (detailRef.current?.legend !== resolvedLegend) {
          setDetailErrorKey(key);
        }
      });
      return () => {
        active = false;
      };
    }
    const controller = new AbortController();
    const cachedNow = readCachedDetail(dataFilters, resolvedLegend);
    const request =
      cachedNow !== null && detailRef.current === null
        ? Promise.resolve(cachedNow.data)
        : fetchMetaLegendDetail(dataFilters, resolvedLegend, controller.signal);
    request
      .then((data) => {
        if (!active) return;
        writeCachedDetail(dataFilters, data);
        applyDetail(data, key);
        setDetailErrorKey(null);
      })
      .catch((error: unknown) => {
        if (!active || isAbortError(error)) return;
        if (isUnauthorizedError(error)) {
          setStatus("unauthorized");
          return;
        }
        if (error instanceof MetaStatsApiError && error.status === 401) {
          setStatus("unauthorized");
          return;
        }
        setDetailErrorKey(key);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [
    detailReady,
    dataFilters,
    currentOverviewKey,
    resolvedLegend,
    detailAttempt,
    online,
    applyDetail,
  ]);

  /* ---------- handlers ---------- */
  const openTab = useCallback(
    (tab: MetaTab) => {
      navigate({ ...filters, tab });
    },
    [filters, navigate],
  );

  const changeMode = useCallback(
    (mode: MetaStatsFilters["mode"]) => {
      navigate({ ...filters, mode });
    },
    [filters, navigate],
  );

  const changePeriod = useCallback(
    (period: MetaStatsFilters["period"]) => {
      navigate({
        ...filters,
        period,
        season: period === filters.period ? filters.season : null,
      });
    },
    [filters, navigate],
  );

  const chooseLegend = useCallback(
    (legend: string) => {
      navigate({ ...filters, legend });
    },
    [filters, navigate],
  );

  const openLegend = useCallback(
    (legend: string) => {
      navigate({ ...filters, tab: "legend", legend });
      if (typeof window !== "undefined") window.scrollTo(0, 0);
    },
    [filters, navigate],
  );

  const retryOverview = useCallback(() => {
    setSlow(false);
    setStatus(overviewRef.current === null ? "loading" : "ready");
    setAttempt((value) => value + 1);
  }, []);

  const retryDetail = useCallback(() => {
    setDetailErrorKey(null);
    setDetailAttempt((value) => value + 1);
  }, []);

  const seeAllTimeAndModes = useCallback(() => {
    navigate({ ...filters, mode: "all", period: "all", season: null });
  }, [filters, navigate]);

  const seeAllTime = useCallback(() => {
    navigate({ ...filters, period: "all", season: null });
  }, [filters, navigate]);

  const noBar = status === "unauthorized";
  const loginHref = status === "unauthorized" ? loginPathForPage() : "/login";

  return (
    <div data-testid="stats" data-state={status === "unauthorized" ? "unauthorized" : status}>
      <div className={styles.wrap}>
        <MetaStatsHeader overview={status === "ready" ? overview : null} />
        {!online && status === "ready" && overview !== null ? (
          <MetaOfflineBanner overview={overview} />
        ) : null}
        {offlineFallback && online && status === "ready" && overview !== null ? (
          <MetaOfflineBanner overview={overview} />
        ) : null}
        {noBar ? null : (
          <MetaStatsBar
            tab={filters.tab}
            mode={filters.mode}
            period={filters.period}
            onTab={openTab}
            onMode={changeMode}
            onPeriod={changePeriod}
          />
        )}

        {status === "unauthorized" ? (
          <div className={styles.view} data-testid="stats-view">
            <MetaMessageState
              testId="stats-session-expired"
              role="alert"
              title="Your session expired"
              body="Sign in again and you'll come back to this tab with the same filters."
            >
              <Link href={loginHref} className="btn btn-primary" data-testid="stats-sign-in">
                Sign in
              </Link>
            </MetaMessageState>
          </div>
        ) : status === "error" ? (
          <div className={styles.view} data-testid="stats-view">
            <MetaMessageState
              testId="stats-error"
              role="alert"
              title="Couldn't load the stats"
              body="The server didn't answer. Your filters are kept."
            >
              <button
                type="button"
                className="btn btn-secondary"
                data-testid="stats-retry"
                onClick={retryOverview}
              >
                Try again
              </button>
            </MetaMessageState>
          </div>
        ) : initialLoading ? (
          <div className={styles.view} data-testid="stats-view">
            <MetaStatsSkeleton slow={slow} />
          </div>
        ) : overview === null ? (
          <div className={styles.view} data-testid="stats-view">
            <MetaStatsSkeleton slow={slow} />
          </div>
        ) : overview.matches === 0 || rows.length === 0 ? (
          <div className={styles.view} data-testid="stats-view">
            <MetaMessageState
              testId="stats-empty"
              title={emptyStateTitle(overview.mode, overview.period)}
              body="Stats come from online matches between two signed-in players. Bot and practice games don't count."
            >
              <Link href="/online" className="btn btn-primary" data-testid="stats-empty-cta">
                Play online
              </Link>
              <button
                type="button"
                className="btn btn-secondary"
                data-testid="stats-empty-wide"
                onClick={seeAllTimeAndModes}
              >
                See all time and modes
              </button>
            </MetaMessageState>
          </div>
        ) : (
          <div
            id="stats-tabpanel"
            role="tabpanel"
            aria-labelledby={`meta-tab-${filters.tab}`}
            aria-busy={stale || undefined}
            className={cx(styles.view, stale && styles.viewStale)}
            data-testid="stats-view"
            data-stale={stale ? "true" : undefined}
          >
            {refreshing ? (
              <span className={styles.srOnly} role="status">
                Updating
              </span>
            ) : null}
            {invalidLegend ? <MetaBadLegendBanner /> : null}
            {filters.tab === "tier" ? (
              <TierListView
                overview={overview}
                query={query}
                onQueryChange={setQuery}
                sortKey={sortKey}
                onSortChange={setSortKey}
                onOpenLegend={openLegend}
              />
            ) : null}
            {filters.tab === "legend" && resolvedRow !== null ? (
              <LegendView
                overview={overview}
                row={resolvedRow}
                rows={rows}
                detail={displayDetail}
                detailError={detailError}
                onLegendChange={chooseLegend}
                onOpenLegend={openLegend}
                onRetryDetail={retryDetail}
              />
            ) : null}
            {filters.tab === "matchups" ? (
              <MatchupsView
                overview={overview}
                rows={rows}
                legend={resolvedLegend}
                onLegendChange={chooseLegend}
                onOpenLegend={openLegend}
                onSeeAllTime={seeAllTime}
              />
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
