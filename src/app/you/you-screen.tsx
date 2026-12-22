"use client";

/**
 * `/you` (#1311): o Cartão do jogador. Um filtro (modo e temporada, mais a
 * Legend das partidas) vale para a tela inteira e mora na URL; os dados vêm de
 * `useYouData`, com números e partidas falhando cada um por si.
 */
import { Bot, TriangleAlert, User, WifiOff } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useIsOnline } from "@/components/offline/OfflineProvider";
import { loginPathForPage, redirectToLogin } from "@/lib/auth/client";
import { cardSlug } from "@/lib/sim/cards/card-detail";
import type { LegendArt } from "@/lib/sim/cards/legend-art";
import { FirstMatchCard, PlayerCard, UnloadedCard } from "./you-card";
import { defaultFilters, parseYouFilters, youHref, type YouFilters } from "./you-data";
import { YouFilterControls, YouHeader } from "./you-header";
import { YourLegends } from "./you-legends";
import { Matches } from "./you-matches";
import { FullState, Note } from "./you-message";
import { RankedPoints } from "./you-points";
import { TextBone, YouSkeleton } from "./you-skeleton";
import {
  countLabel,
  emptyMatchesText,
  legendNames,
  PAGE_SIZE,
  seasonEndsLabel,
  seasonName,
  sinceLabel,
} from "./you-text";
import { useMatchDetails, useYouData } from "./use-you-data";
import { legendParts, monthName } from "../leaderboard/leaderboard-text";
import styles from "./you.module.css";

export interface YouScreenProps {
  readonly playerName: string;
  readonly currentSeason: string;
  readonly art: LegendArt;
}

/** Monta quando a conexão cai; o "agora" é esse momento. */
function OfflineNote({ loadedAt }: { readonly loadedAt: number }) {
  const [now] = useState(() => Date.now());
  return (
    <Note kind="info" icon={WifiOff} testId="you-offline-note">
      You’re offline. These are your numbers from {sinceLabel(loadedAt, now)}.
    </Note>
  );
}

/** Leva às partidas quando elas estão abaixo da dobra. */
function showMatches() {
  const list = document.getElementById("you-matches");
  if (!list || list.getBoundingClientRect().top <= window.innerHeight * 0.7) return;
  const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  list.scrollIntoView?.({ block: "start", behavior: calm ? "auto" : "smooth" });
}

export function YouScreen({ playerName, currentSeason, art }: YouScreenProps) {
  const params = useSearchParams();
  const parsed = parseYouFilters(params, currentSeason);
  const filters = parsed.ok ? parsed.value : defaultFilters(currentSeason);
  const legend = Object.keys(art).find((name) => cardSlug(name) === filters.legend) ?? null;
  const online = useIsOnline();
  const [expired, setExpired] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const data = useYouData({
    filters,
    legend,
    enabled: parsed.ok && !expired,
    online,
    onExpired: setExpired,
  });
  // O setter é estável: uma função nova a cada render reiniciaria a busca.
  const details = useMatchDetails(setExpired);

  useEffect(() => {
    if (expired) redirectToLogin();
  }, [expired]);

  const navigate = (next: YouFilters) => {
    setOpenId(null);
    const href = youHref(next, currentSeason);
    if (href !== `${window.location.pathname}${window.location.search}`) {
      window.history.pushState(null, "", href);
    }
  };

  const toggle = (matchId: string) => {
    setOpenId(openId === matchId ? null : matchId);
    if (openId !== matchId) details.load(matchId);
  };

  const { stats, list, last, busy } = data;
  const numbers = stats && "data" in stats ? stats.data : null;
  const page = list && "data" in list ? list.data : null;
  const loadedAt = Math.max(
    stats && "data" in stats ? stats.at : 0,
    list && "data" in list ? list.at : 0,
  );
  const neverPlayed =
    numbers !== null &&
    numbers.legends.length === 0 &&
    numbers.previous === null &&
    last !== undefined &&
    "data" in last &&
    last.data === null;

  const state = !parsed.ok
    ? "invalid"
    : expired
      ? "expired"
      : stats === undefined || list === undefined
        ? "loading"
        : "failed" in stats && "failed" in list
          ? online
            ? "error"
            : "offline"
          : neverPlayed
            ? "new"
            : "ready";

  const season = filters.season;
  const summary = (() => {
    if (state === "loading") return <TextBone width={220} />;
    if (state === "offline" || state === "error" || state === "expired") return null;
    if (state === "invalid") return null;
    const parts = [seasonName(season)];
    // Trocando o filtro, a contagem na tela ainda é a antiga; o prazo da temporada não muda.
    if (numbers && !busy.stats) parts.push(countLabel(numbers.totals.games, filters.mode));
    if (numbers?.seasonEndsAt && numbers.season === season) {
      parts.push(seasonEndsLabel(numbers.seasonEndsAt, loadedAt));
    }
    return parts.join(" · ");
  })();

  const seasons = [...new Set([currentSeason, ...(numbers?.seasons ?? []), season])]
    .filter((value) => value !== "all")
    .sort()
    .reverse();
  const controls =
    state === "loading" || state === "ready" ? (
      <YouFilterControls
        mode={filters.mode}
        season={season}
        seasons={seasons}
        onMode={(mode) => navigate({ ...filters, mode })}
        onSeason={(value) => navigate({ ...filters, season: value, legend: "" })}
      />
    ) : undefined;

  const entry = numbers?.legends.find((candidate) => candidate.legend === legend) ?? null;
  const legendName =
    legend === null
      ? null
      : (legendNames([
          ...(numbers?.legends.map((candidate) => candidate.legend) ?? []),
          legend,
        ]).get(legend) ?? legendParts(legend).name);

  const matches = () => {
    const items = page?.items ?? null;
    const totals = legend === null ? numbers?.totals : (entry ?? { games: 0, wins: 0, losses: 0 });
    const left = totals && items ? totals.games - items.length : 0;
    const previous =
      season === currentSeason &&
      filters.mode === "all" &&
      legend === null &&
      numbers?.totals.games === 0 &&
      numbers.ranked === null
        ? numbers.previous
        : null;
    return (
      <div id="you-matches" className={styles.anchor}>
        <Matches
          art={art}
          now={loadedAt}
          items={items}
          record={totals ? `${totals.wins}–${totals.losses}` : null}
          legendName={legendName}
          busy={busy.list && !busy.stats}
          openId={openId}
          detail={openId === null ? null : details.state(openId)}
          next={page?.nextCursor ? (left > 0 ? Math.min(PAGE_SIZE, left) : PAGE_SIZE) : null}
          more={data.more}
          empty={
            previous
              ? {
                  title: "The season just started",
                  text: `Your first match of ${monthName(season)} shows up here.`,
                  action: `See ${seasonName(previous.season)}`,
                }
              : {
                  title: "No matches here",
                  text: emptyMatchesText({ legend: legendName, mode: filters.mode, season }),
                  action: "Show all matches",
                }
          }
          onEmptyAction={() =>
            navigate(
              previous
                ? { ...defaultFilters(currentSeason), season: previous.season }
                : defaultFilters(currentSeason),
            )
          }
          onClearLegend={() => navigate({ ...filters, legend: "" })}
          onToggle={toggle}
          onRetryDetail={() => openId !== null && details.load(openId)}
          onMore={data.loadMore}
          onRetry={data.retry}
        />
      </div>
    );
  };

  const body = () => {
    const lastLegend = last && "data" in last ? (last.data?.yourDeck.legend ?? null) : null;
    const chart = numbers && filters.mode !== "casual" && numbers.points.length > 0;
    const legends = numbers !== null && numbers.legends.length > 0;
    return (
      <>
        {online ? null : <OfflineNote loadedAt={loadedAt} />}
        <div
          className={busy.stats ? styles.busy : undefined}
          aria-busy={busy.stats || undefined}
          data-testid="you-content"
        >
          {numbers ? (
            <PlayerCard
              playerName={playerName}
              art={art}
              stats={numbers}
              lastLegend={lastLegend}
              mode={filters.mode}
              season={season}
              currentSeason={currentSeason}
            />
          ) : (
            <UnloadedCard playerName={playerName} onRetry={data.retry} />
          )}
          {chart || legends ? (
            <div className={chart && legends ? styles.bg : `${styles.bg} ${styles.one}`}>
              {chart ? (
                <RankedPoints points={numbers.points} season={season} now={loadedAt} />
              ) : null}
              {legends ? (
                <YourLegends
                  legends={numbers.legends}
                  art={art}
                  selected={legend}
                  onToggle={(name) => {
                    const slug = name === legend ? "" : cardSlug(name);
                    navigate({ ...filters, legend: slug });
                    if (slug !== "") showMatches();
                  }}
                />
              ) : null}
            </div>
          ) : null}
          {matches()}
        </div>
      </>
    );
  };

  return (
    <div className={styles.stack} data-testid="you" data-state={state}>
      <YouHeader summary={summary} controls={controls} />
      {state === "loading" ? <YouSkeleton /> : null}
      {state === "ready" ? body() : null}
      {state === "new" ? <FirstMatchCard playerName={playerName} /> : null}
      {state === "invalid" && !parsed.ok ? (
        <FullState
          icon={TriangleAlert}
          alert
          testId="you-invalid-filters"
          title="That filter doesn’t exist"
          text={parsed.error}
          actions={
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => navigate(defaultFilters(currentSeason))}
            >
              Show all matches
            </button>
          }
        />
      ) : null}
      {state === "offline" ? (
        <FullState
          icon={WifiOff}
          testId="you-offline"
          title="You’re offline"
          text="Your rank and matches need internet. You can still play against the bot."
          actions={
            <>
              <Link href="/practice?vs=bot" className="btn btn-primary">
                <Bot aria-hidden="true" size={16} />
                Play vs Bot
              </Link>
              <button type="button" className="btn btn-secondary" onClick={data.retry}>
                Try again
              </button>
            </>
          }
        />
      ) : null}
      {state === "error" ? (
        <FullState
          icon={TriangleAlert}
          alert
          testId="you-error"
          title="Couldn’t load your profile"
          text="Your matches are safe. It’s usually back in a moment."
          actions={
            <button
              type="button"
              className="btn btn-primary"
              onClick={data.retry}
              data-testid="you-retry"
            >
              Try again
            </button>
          }
        />
      ) : null}
      {state === "expired" ? (
        <FullState
          icon={User}
          alert
          testId="you-session-expired"
          title="Your session expired"
          text="Sign in again and you’ll come back here."
          actions={
            <a href={loginPathForPage()} className="btn btn-primary" data-testid="you-sign-in">
              Sign in
            </a>
          }
        />
      ) : null}
    </div>
  );
}
