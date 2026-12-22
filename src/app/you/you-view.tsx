"use client";

import {
  BadgeCheck,
  ChartColumn,
  ChevronRight,
  Crown,
  History,
  Play,
  Swords,
  Trophy,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { isUnauthorizedError, loginPathForPage, redirectToLogin } from "@/lib/auth/client";
import { rankFor } from "@/lib/sim/online/ranks";
import { RankEmblem } from "@/components/ranks/RankEmblem";
import { RankProgress } from "@/components/ranks/RankProgress";
import { formatPeriodLabel, formatStreak } from "@/lib/stats/format";
import {
  DEFAULT_YOU_FILTERS,
  YOU_MODES,
  YOU_PERIODS,
  type YouFilters,
  type YouMode,
  type YouPeriod,
  type UserMatchItem,
  type UserStats,
  type UserTopDeck,
  deckSourceLabel,
  fetchUserMatches,
  fetchUserStats,
  formatIsoUtcDateTime,
  formatMatchDuration,
  formatRatingDelta,
  formatRecordAria,
  formatWinLoss,
  formatWinRateFor,
  isAbortError,
  lowSampleLabel,
  matchDetailPath,
  modeLabel,
  reasonLabel,
  resultLabel,
  youMatchesHref,
} from "./you-data";
import { YouBodySkeleton } from "./you-skeleton";
import styles from "./you.module.css";

export interface YouProfile {
  readonly displayName: string;
  readonly premium: boolean;
}

export interface YouViewProps {
  readonly profile: YouProfile;
  readonly filters: YouFilters;
  readonly currentSeason: string;
}

type LoadState =
  | { readonly kind: "loading" }
  | { readonly kind: "error" }
  | { readonly kind: "unauthorized" }
  | {
      readonly kind: "ready";
      readonly stats: UserStats;
      readonly matches: readonly UserMatchItem[];
      readonly nextCursor: string | null;
    };

const MODE_LABELS: Readonly<Record<YouMode, string>> = {
  all: "All",
  casual: "Casual",
  ranked: "Ranked",
};

function opponentName(item: UserMatchItem): string {
  if (item.opponent === null) return "Deleted player";
  const name = item.opponent.displayName.trim();
  return name === "" ? "Player" : name;
}

function modeRowLabel(mode: YouMode): string {
  if (mode === "all") return "All modes";
  return modeLabel(mode);
}

function YouHeader({ profile }: { readonly profile: YouProfile }) {
  return (
    <header className={styles.head}>
      <div className={styles.headCopy}>
        <p className={`overline ${styles.kicker}`}>Profile</p>
        <h1 className={styles.title}>You</h1>
        <p className={styles.lede}>
          Your record, top decks and recent online matches across Casual and Ranked play. Times are
          shown in UTC.
        </p>
      </div>
      <div className={styles.profileCard} data-testid="you-profile">
        <div className={styles.profileTop}>
          <div className={styles.profileText}>
            <p className={styles.profileLabel}>Player</p>
            <p className={styles.profileName} data-testid="you-profile-name">
              {profile.displayName}
            </p>
          </div>
          {profile.premium ? (
            <span className="chip chip-gold" data-testid="you-plan-badge">
              <Crown aria-hidden="true" size={12} strokeWidth={1.9} />
              Premium
            </span>
          ) : (
            <span className="chip chip-muted" data-testid="you-plan-badge">
              <BadgeCheck aria-hidden="true" size={12} strokeWidth={1.9} />
              Free
            </span>
          )}
        </div>
        <div className={styles.profileLinks}>
          <Link href="/stats" className={styles.profileLink} data-testid="you-stats-link">
            <ChartColumn aria-hidden="true" size={14} strokeWidth={1.8} />
            Stats
          </Link>
          <Link
            href="/leaderboard"
            className={styles.profileLink}
            data-testid="you-leaderboard-link"
          >
            <Trophy aria-hidden="true" size={14} strokeWidth={1.8} />
            Leaderboard
          </Link>
          <Link href="/account" className={styles.profileLink}>
            <BadgeCheck aria-hidden="true" size={14} strokeWidth={1.8} />
            Account
          </Link>
        </div>
      </div>
    </header>
  );
}

function StatCard({
  label,
  value,
  detail,
  testId,
  children,
}: {
  readonly label: string;
  readonly value: string;
  readonly detail: string;
  readonly testId: string;
  readonly children?: React.ReactNode;
}) {
  return (
    <div className={styles.statCard} data-testid={testId}>
      <p className={styles.statLabel}>{label}</p>
      <p className={styles.statValue}>{value}</p>
      <p className={styles.statDetail}>{detail}</p>
      {children}
    </div>
  );
}

function SummarySection({ stats }: { readonly stats: UserStats }) {
  const streak = formatStreak(stats.streak);
  const ranked = stats.ranked;
  const rankedRank = ranked === null ? null : rankFor(ranked.rating);
  const modes: { readonly key: YouMode; readonly totals: UserStats["byMode"]["casual"] }[] = [
    { key: "all", totals: { games: stats.games, wins: stats.wins, losses: stats.losses } },
    { key: "casual", totals: stats.byMode.casual },
    { key: "ranked", totals: stats.byMode.ranked },
  ];

  return (
    <section className={styles.section} aria-labelledby="you-summary-title">
      <h2 id="you-summary-title" className={styles.sectionTitle}>
        Summary
      </h2>

      <div className={styles.summaryGrid} data-testid="you-summary">
        <StatCard
          label="Games"
          value={String(stats.games)}
          detail="All modes · all time"
          testId="you-stat-games"
        />
        <StatCard
          label="W–L"
          value={formatWinLoss(stats.wins, stats.losses)}
          detail={`${formatWinRateFor(stats.wins, stats.games)} win rate · ${stats.games} games`}
          testId="you-stat-record"
        />
        <StatCard
          label="Current streak"
          value={streak ?? "—"}
          detail="Most recent matches first"
          testId="you-stat-streak"
        />
        {ranked === null ? (
          <StatCard
            label="Ranked"
            value="Unrated"
            detail="Play Ranked to earn a rating."
            testId="you-stat-ranked"
          >
            <Link
              href="/online?mode=ranked"
              className={styles.inlineCta}
              data-testid="you-unrated-cta"
            >
              Play Ranked
              <ChevronRight aria-hidden="true" size={14} strokeWidth={1.8} />
            </Link>
          </StatCard>
        ) : rankedRank === null ? null : (
          <StatCard
            label="Ranked rating"
            value={String(ranked.rating)}
            detail={`${ranked.rank === null ? "Unranked" : `Rank #${ranked.rank}`} · Peak ${ranked.peakRating}`}
            testId="you-stat-ranked"
          >
            <div
              className={styles.rankedRank}
              data-testid="you-ranked-rank"
              data-tier={rankedRank.tier.id}
            >
              <span className={styles.rankedRankIcon} data-tier={rankedRank.tier.id}>
                <RankEmblem tier={rankedRank.tier.id} size={28} />
              </span>
              <div className={styles.rankedRankText}>
                <p className={styles.rankedRankName} data-testid="you-ranked-tier">
                  {rankedRank.tier.name}
                </p>
                <RankProgress rating={ranked.rating} testId="you-ranked-progress" />
              </div>
            </div>
            <p className={styles.statSubdetail} data-testid="you-ranked-season">
              {formatPeriodLabel("season", ranked.season)}
            </p>
          </StatCard>
        )}
      </div>

      <div className={styles.tableWrap}>
        <table className={styles.modeTable} data-testid="you-mode-table">
          <caption className={styles.tableCaption}>
            Win–loss record by mode with games played (all time, UTC)
          </caption>
          <thead>
            <tr>
              <th scope="col">Mode</th>
              <th scope="col" className={styles.numCol}>
                Games
              </th>
              <th scope="col" className={styles.numCol}>
                W–L
              </th>
              <th scope="col" className={styles.numCol}>
                Win rate
              </th>
            </tr>
          </thead>
          <tbody>
            {modes.map(({ key, totals }) => (
              <tr key={key} data-testid="you-mode-row" data-mode={key}>
                <th scope="row" className={styles.modeName}>
                  {modeRowLabel(key)}
                </th>
                <td
                  className={`${styles.numCol} ${styles.numCell}`}
                  data-testid={`you-mode-${key}-games`}
                >
                  {totals.games}
                </td>
                <td className={`${styles.numCol} ${styles.numCell}`}>
                  <span aria-label={formatRecordAria(totals.wins, totals.losses)}>
                    {formatWinLoss(totals.wins, totals.losses)}
                  </span>
                </td>
                <td className={`${styles.numCol} ${styles.numCell}`}>
                  {formatWinRateFor(totals.wins, totals.games)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function TopDeckCell({ deck }: { readonly deck: UserTopDeck }) {
  const lowSample = lowSampleLabel(deck.games);
  return (
    <div className={styles.deckCell}>
      <span className={styles.deckTitle} title={deck.deckName}>
        {deck.deckName}
      </span>
      <span className={styles.deckSub} title={`${deck.legend} · ${deck.champion}`}>
        {deck.legend} · {deck.champion}
      </span>
      <span className={styles.deckChips}>
        <span className="chip chip-muted" data-testid="you-top-deck-source">
          {deckSourceLabel(deck.deckSource)}
        </span>
        {lowSample === null ? null : (
          <span className="chip chip-dashed" data-testid="you-top-deck-low-sample">
            {lowSample}
          </span>
        )}
      </span>
    </div>
  );
}

function TopDecksSection({ decks }: { readonly decks: readonly UserTopDeck[] }) {
  return (
    <section className={styles.section} aria-labelledby="you-top-decks-title">
      <div className={styles.sectionHead}>
        <h2 id="you-top-decks-title" className={styles.sectionTitle}>
          Top decks
        </h2>
        <p className={styles.sectionNote}>
          Grouped by deck snapshot; renaming or deleting a saved deck later doesn&apos;t rewrite
          history.
        </p>
      </div>

      {decks.length === 0 ? (
        <p className={styles.sectionEmpty} data-testid="you-top-decks-empty">
          No decks recorded yet.
        </p>
      ) : (
        <>
          <div className={styles.decksTableWrap}>
            <table className={styles.decksTable} data-testid="you-top-decks-table">
              <caption className={styles.tableCaption}>
                Most played decks by games, with wins–losses and win rate (all time, UTC)
              </caption>
              <thead>
                <tr>
                  <th scope="col">Deck</th>
                  <th scope="col" className={styles.numCol}>
                    Games
                  </th>
                  <th scope="col" className={styles.numCol}>
                    W–L
                  </th>
                  <th scope="col" className={styles.numCol}>
                    Win rate
                  </th>
                </tr>
              </thead>
              <tbody>
                {decks.map((deck) => (
                  <tr
                    key={`${deck.deckSource}-${deck.deckName}-${deck.legend}-${deck.champion}`}
                    data-testid="you-top-deck-row"
                  >
                    <td className={styles.primaryCell}>
                      <TopDeckCell deck={deck} />
                    </td>
                    <td className={`${styles.numCol} ${styles.numCell}`}>{deck.games}</td>
                    <td className={`${styles.numCol} ${styles.numCell}`}>
                      <span aria-label={formatRecordAria(deck.wins, deck.losses)}>
                        {formatWinLoss(deck.wins, deck.losses)}
                      </span>
                    </td>
                    <td className={`${styles.numCol} ${styles.numCell}`}>
                      {formatWinRateFor(deck.wins, deck.games)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className={styles.deckCardList} data-testid="you-top-decks-list">
            {decks.map((deck) => (
              <li
                key={`${deck.deckSource}-${deck.deckName}-${deck.legend}-${deck.champion}`}
                className={styles.deckCard}
                data-testid="you-top-deck-card"
              >
                <TopDeckCell deck={deck} />
                <dl className={styles.deckStats}>
                  <div>
                    <dt>Games</dt>
                    <dd>{deck.games}</dd>
                  </div>
                  <div>
                    <dt>W–L</dt>
                    <dd aria-label={formatRecordAria(deck.wins, deck.losses)}>
                      {formatWinLoss(deck.wins, deck.losses)}
                    </dd>
                  </div>
                  <div>
                    <dt>Win rate</dt>
                    <dd>{formatWinRateFor(deck.wins, deck.games)}</dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function FilterGroup<T extends string>({
  labelId,
  label,
  options,
  value,
  hrefFor,
  testIdPrefix,
}: {
  readonly labelId: string;
  readonly label: string;
  readonly options: readonly { readonly value: T; readonly label: string }[];
  readonly value: T;
  readonly hrefFor: (option: T) => string;
  readonly testIdPrefix: string;
}) {
  return (
    <div className={styles.filterGroup} role="group" aria-labelledby={labelId}>
      <span id={labelId} className={styles.filterLabel}>
        {label}
      </span>
      <ul className={styles.filterOptions}>
        {options.map((option) => {
          const active = option.value === value;
          return (
            <li key={option.value}>
              <Link
                href={hrefFor(option.value)}
                className={
                  active ? `${styles.filterLink} ${styles.filterLinkActive}` : styles.filterLink
                }
                aria-current={active ? "true" : undefined}
                data-testid={`${testIdPrefix}-${option.value}`}
              >
                {option.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function MatchCard({ item }: { readonly item: UserMatchItem }) {
  const opponent = opponentName(item);
  const won = item.result === "win";
  const delta = item.ratingDelta;
  const dateLabel = formatIsoUtcDateTime(item.finishedAt);
  return (
    <li
      className={styles.matchCard}
      data-testid="you-match"
      data-mode={item.mode}
      data-result={item.result}
    >
      <div className={styles.matchMain}>
        <div className={styles.matchTop}>
          <span
            className={`chip ${won ? "chip-ok" : "chip-danger"}`}
            data-testid="you-match-result"
          >
            {won ? (
              <Trophy aria-hidden="true" size={12} strokeWidth={1.9} />
            ) : (
              <Swords aria-hidden="true" size={12} strokeWidth={1.9} />
            )}
            {resultLabel(item.result)}
          </span>
          <span className={styles.matchOpponent} data-testid="you-match-opponent">
            vs {opponent}
          </span>
          <span className="chip chip-muted" data-testid="you-match-mode">
            {modeLabel(item.mode)}
          </span>
        </div>
        <dl className={styles.matchDecks}>
          <div>
            <dt>Your deck</dt>
            <dd data-testid="you-match-your-deck">
              {item.yourDeck.name} · {item.yourDeck.legend} · {item.yourDeck.champion}
            </dd>
          </div>
          <div>
            <dt>Opponent deck</dt>
            <dd data-testid="you-match-opponent-deck">
              {item.opponentDeck.legend} · {item.opponentDeck.champion}
            </dd>
          </div>
        </dl>
      </div>
      <div className={styles.matchSide}>
        <dl className={styles.matchMeta}>
          <div>
            <dt>Played (UTC)</dt>
            <dd data-testid="you-match-date">{dateLabel}</dd>
          </div>
          <div>
            <dt>Duration</dt>
            <dd data-testid="you-match-duration">{formatMatchDuration(item.durationMs)}</dd>
          </div>
          <div>
            <dt>Reason</dt>
            <dd data-testid="you-match-reason">{reasonLabel(item.reason)}</dd>
          </div>
          {item.mode === "ranked" ? (
            <div>
              <dt>Rating</dt>
              <dd
                className={
                  delta === null
                    ? styles.deltaNone
                    : delta > 0
                      ? styles.deltaUp
                      : delta < 0
                        ? styles.deltaDown
                        : undefined
                }
                data-testid="you-match-rating-delta"
              >
                {formatRatingDelta(delta)}
              </dd>
            </div>
          ) : null}
        </dl>
        <Link
          href={matchDetailPath(item.matchId)}
          className={styles.detailLink}
          data-testid="you-match-link"
          aria-label={`View match details against ${opponent}, ${dateLabel}`}
        >
          View details
          <ChevronRight aria-hidden="true" size={15} strokeWidth={1.9} />
        </Link>
      </div>
    </li>
  );
}

function YouBody({
  state,
  filters,
  currentSeason,
  loadingMore,
  moreError,
  onLoadMore,
  onRetry,
}: {
  readonly state: LoadState;
  readonly filters: YouFilters;
  readonly currentSeason: string;
  readonly loadingMore: boolean;
  readonly moreError: boolean;
  readonly onLoadMore: () => void;
  readonly onRetry: () => void;
}) {
  if (state.kind === "loading") return <YouBodySkeleton />;

  if (state.kind === "unauthorized") {
    return (
      <section className={styles.errorState} role="alert" data-testid="you-session-expired">
        <h2 className={styles.errorTitle}>Your session has expired</h2>
        <p className={styles.muted}>Sign in again to see your stats and match history.</p>
        <div className={styles.errorActions}>
          <a href={loginPathForPage()} className="btn btn-primary" data-testid="you-sign-in">
            Sign in
          </a>
        </div>
      </section>
    );
  }

  if (state.kind === "error") {
    return (
      <section className={styles.errorState} role="alert" data-testid="you-error">
        <h2 className={styles.errorTitle}>Couldn&apos;t load your stats</h2>
        <p className={styles.muted}>
          Your stats and match history are unavailable right now. Try again in a moment.
        </p>
        <div className={styles.errorActions}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onRetry}
            data-testid="you-retry"
          >
            Try again
          </button>
          <Link href="/play" className="btn btn-secondary">
            Back to Play
          </Link>
        </div>
      </section>
    );
  }

  const { stats, matches, nextCursor } = state;
  if (stats.games === 0) {
    return (
      <section className={styles.empty} aria-labelledby="you-empty-title" data-testid="you-empty">
        <span className={styles.emptyIcon} aria-hidden="true">
          <Swords size={26} strokeWidth={1.8} />
        </span>
        <h2 id="you-empty-title" className={styles.emptyTitle}>
          Play your first match
        </h2>
        <p className={styles.muted}>
          Finished Casual and Ranked online matches will appear here with your record, streak and
          top decks.
        </p>
        <div className={styles.emptyActions}>
          <Link href="/play" className="btn btn-primary" data-testid="you-empty-play">
            <Play aria-hidden="true" size={15} strokeWidth={2} />
            Play
          </Link>
          <Link href="/online" className="btn btn-secondary" data-testid="you-empty-online">
            Play online
          </Link>
        </div>
      </section>
    );
  }

  const modeOptions: readonly { readonly value: YouMode; readonly label: string }[] = YOU_MODES.map(
    (mode) => ({ value: mode, label: MODE_LABELS[mode] }),
  );
  const periodOptions: readonly { readonly value: YouPeriod; readonly label: string }[] =
    YOU_PERIODS.map((period) => ({
      value: period,
      label: formatPeriodLabel(period, period === "season" ? currentSeason : null),
    }));

  return (
    <>
      <SummarySection stats={stats} />
      <TopDecksSection decks={stats.topDecks} />

      <section className={styles.section} aria-labelledby="you-matches-title">
        <div className={styles.sectionHead}>
          <h2 id="you-matches-title" className={styles.sectionTitle}>
            Recent matches
          </h2>
          <p className={styles.sectionNote} data-testid="you-filter-summary">
            {matchesLoadedLabel(filters, currentSeason)} · newest first
          </p>
        </div>

        <nav className={styles.filters} aria-label="Match filters">
          <FilterGroup
            labelId="you-filter-mode-label"
            label="Mode"
            options={modeOptions}
            value={filters.mode}
            hrefFor={(mode) => youMatchesHref({ ...filters, mode })}
            testIdPrefix="you-filter-mode"
          />
          <FilterGroup
            labelId="you-filter-period-label"
            label="Period"
            options={periodOptions}
            value={filters.period}
            hrefFor={(period) => youMatchesHref({ ...filters, period })}
            testIdPrefix="you-filter-period"
          />
        </nav>

        {matches.length === 0 ? (
          <section
            className={styles.matchesEmpty}
            aria-labelledby="you-matches-empty-title"
            data-testid="you-matches-empty"
          >
            <span className={styles.matchesEmptyIcon} aria-hidden="true">
              <History size={20} strokeWidth={1.8} />
            </span>
            <h3 id="you-matches-empty-title" className={styles.matchesEmptyTitle}>
              No matches in this filter
            </h3>
            <p className={styles.muted}>
              Try a different mode or period to see the rest of your match history.
            </p>
            {filters.mode !== DEFAULT_YOU_FILTERS.mode ||
            filters.period !== DEFAULT_YOU_FILTERS.period ? (
              <Link href="/you" className="btn btn-secondary" data-testid="you-matches-reset">
                Show all matches
              </Link>
            ) : null}
          </section>
        ) : (
          <>
            <ul className={styles.matchList} data-testid="you-match-list">
              {matches.map((item) => (
                <MatchCard key={item.matchId} item={item} />
              ))}
            </ul>

            {nextCursor !== null ? (
              <div className={styles.moreArea}>
                {moreError ? (
                  <p className={styles.moreError} role="alert" data-testid="you-more-error">
                    Couldn&apos;t load more matches. Try again.
                  </p>
                ) : null}
                <button
                  type="button"
                  className={`btn btn-secondary ${styles.loadMore}`}
                  onClick={onLoadMore}
                  disabled={loadingMore}
                  aria-busy={loadingMore}
                  data-testid="you-load-more"
                >
                  {loadingMore ? "Loading more…" : moreError ? "Try again" : "Load more matches"}
                </button>
                {loadingMore ? (
                  <span className={styles.srOnly} role="status">
                    Loading more matches…
                  </span>
                ) : null}
              </div>
            ) : (
              <p className={styles.endNote} data-testid="you-matches-end">
                No more matches.
              </p>
            )}
          </>
        )}
      </section>
    </>
  );
}

function matchesLoadedLabel(filters: YouFilters, currentSeason: string): string {
  const mode =
    filters.mode === "all" ? "All modes" : filters.mode === "casual" ? "Casual" : "Ranked";
  return `${mode} · ${formatPeriodLabel(filters.period, filters.period === "season" ? currentSeason : null)}`;
}

export function YouView(props: YouViewProps) {
  return (
    <YouViewInner
      key={`${props.filters.mode}:${props.filters.period}`}
      profile={props.profile}
      filters={props.filters}
      currentSeason={props.currentSeason}
    />
  );
}

function YouViewInner({ profile, filters, currentSeason }: YouViewProps) {
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const generation = useRef(0);
  const { mode, period } = filters;

  useEffect(() => {
    generation.current += 1;
    const currentGeneration = generation.current;
    const controller = new AbortController();
    let active = true;
    // O app serverless usa um pool `max: 1` (#1066): duas leituras concorrentes
    // do cliente compartilham a única conexão e estouram o deadline (#1109/#1113).
    // Busca em sequência para cada endpoint ter o orçamento inteiro.
    (async () => {
      const stats = await fetchUserStats(controller.signal);
      if (!active || controller.signal.aborted || generation.current !== currentGeneration) return;
      const page = await fetchUserMatches({ mode, period }, null, controller.signal);
      if (!active || generation.current !== currentGeneration) return;
      setState({
        kind: "ready",
        stats,
        matches: page.items,
        nextCursor: page.nextCursor,
      });
    })().catch((error: unknown) => {
      if (!active || generation.current !== currentGeneration || isAbortError(error)) return;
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
  }, [mode, period, attempt]);

  useEffect(() => {
    if (state.kind !== "unauthorized") return;
    redirectToLogin();
  }, [state.kind]);

  const retry = useCallback(() => {
    setState({ kind: "loading" });
    setLoadingMore(false);
    setMoreError(false);
    setAttempt((value) => value + 1);
  }, []);

  const loadMore = useCallback(() => {
    if (state.kind !== "ready" || state.nextCursor === null || loadingMore) return;
    const cursor = state.nextCursor;
    const currentGeneration = generation.current;
    setLoadingMore(true);
    setMoreError(false);
    fetchUserMatches(filters, cursor)
      .then((page) => {
        if (generation.current !== currentGeneration) return;
        setState((previous) => {
          if (previous.kind !== "ready") return previous;
          const known = new Set(previous.matches.map((item) => item.matchId));
          const added = page.items.filter((item) => !known.has(item.matchId));
          return {
            ...previous,
            matches: [...previous.matches, ...added],
            nextCursor: page.nextCursor,
          };
        });
      })
      .catch((error: unknown) => {
        if (generation.current !== currentGeneration || isAbortError(error)) return;
        if (isUnauthorizedError(error)) {
          setState({ kind: "unauthorized" });
          setMoreError(false);
          return;
        }
        setMoreError(true);
      })
      .finally(() => {
        if (generation.current === currentGeneration) setLoadingMore(false);
      });
  }, [filters, loadingMore, state]);

  return (
    <div className={styles.pageInner} data-testid="you">
      <YouHeader profile={profile} />
      <YouBody
        state={state}
        filters={filters}
        currentSeason={currentSeason}
        loadingMore={loadingMore}
        moreError={moreError}
        onLoadMore={loadMore}
        onRetry={retry}
      />
    </div>
  );
}

export function YouFilterInvalid({
  message,
  profile,
}: {
  readonly message: string;
  readonly profile: YouProfile;
}) {
  return (
    <div className={styles.pageInner} data-testid="you">
      <YouHeader profile={profile} />
      <section className={styles.errorState} role="alert" data-testid="you-invalid-filters">
        <h2 className={styles.errorTitle}>That match filter isn&apos;t valid</h2>
        <p className={styles.muted}>{message}</p>
        <div className={styles.errorActions}>
          <Link href="/you" className="btn btn-secondary" data-testid="you-invalid-reset">
            Reset filters
          </Link>
        </div>
      </section>
    </div>
  );
}

export type { YouFilters, YouMode, YouPeriod };
