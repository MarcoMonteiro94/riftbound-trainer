"use client";

/**
 * `/leaderboard` (#1133, #1300): busca o ranking no cliente pela API autenticada
 * (a leitura no SSR estourava o deadline de 4 s em produção) e guarda a
 * temporada e a Legend na URL. A busca por jogador e o filtro rodam sobre as
 * linhas já carregadas, sem novo pedido.
 */
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useIsOnline } from "@/components/offline/OfflineProvider";
import { isUnauthorizedError, loginPathForPage, redirectToLogin } from "@/lib/auth/client";
import {
  LEADERBOARD_MAX_LIMIT,
  leaderboardSeasonSchema,
  type LeaderboardPayload,
} from "@/lib/leaderboard";
import { fetchLeaderboard, isAbortError } from "./leaderboard-data";
import { LeaderboardHeader } from "./leaderboard-header";
import { LeaderboardSkeleton } from "./leaderboard-skeleton";
import { legendOptions } from "./leaderboard-text";
import {
  LeaderboardMessage,
  LeaderboardView,
  MissingSeason,
  type LegendArt,
} from "./leaderboard-view";

/** Depois disto o carregamento avisa que está demorando. */
const SLOW_AFTER_MS = 2_000;

interface Loaded {
  readonly data: LeaderboardPayload;
  readonly at: number;
}

interface Cache {
  readonly latest: Loaded | null;
  readonly seasons: Readonly<Record<string, Loaded>>;
}

export interface LeaderboardScreenProps {
  readonly currentSeason: string;
  readonly art: LegendArt;
}

export function LeaderboardScreen({ currentSeason, art }: LeaderboardScreenProps) {
  const params = useSearchParams();
  const season = params.get("season") ?? currentSeason;
  const legend = params.get("legend") ?? "";
  const valid = leaderboardSeasonSchema.safeParse(season).success;
  const online = useIsOnline();
  const [search, setSearch] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [cache, setCache] = useState<Cache>({ latest: null, seasons: {} });
  const [failure, setFailure] = useState<{ season: string; unauthorized: boolean } | null>(null);
  const [slow, setSlow] = useState(false);
  const fetched = useRef(new Set<string>());

  useEffect(() => {
    // Sem internet, a última tabela desta temporada fica na tela até a conexão voltar.
    if (!valid || (!online && fetched.current.has(season))) return;
    const controller = new AbortController();
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    const settle = () => {
      clearTimeout(timer);
      setSlow(false);
    };
    fetchLeaderboard({ season, limit: LEADERBOARD_MAX_LIMIT }, controller.signal)
      .then((data) => {
        settle();
        fetched.current.add(season);
        const loaded = { data, at: Date.now() };
        setCache((previous) => ({
          latest: loaded,
          seasons: { ...previous.seasons, [season]: loaded },
        }));
        setFailure(null);
      })
      .catch((error: unknown) => {
        if (isAbortError(error)) return;
        settle();
        setFailure({ season, unauthorized: isUnauthorizedError(error) });
      });
    return () => {
      controller.abort();
      settle();
    };
  }, [attempt, online, season, valid]);

  useEffect(() => {
    if (failure?.unauthorized) redirectToLogin();
  }, [failure]);

  const navigate = (next: { readonly season: string; readonly legend: string }) => {
    const query = new URLSearchParams();
    if (next.season !== currentSeason) query.set("season", next.season);
    if (next.legend !== "") query.set("legend", next.legend);
    const suffix = query.size > 0 ? `?${query}` : "";
    if (suffix !== window.location.search) {
      window.history.pushState(null, "", `/leaderboard${suffix}`);
    }
  };
  const onSeason = (value: string) => {
    setSearch("");
    navigate({ season: value, legend: "" });
  };
  const onLegend = (value: string) => navigate({ season, legend: value });
  const onClear = () => {
    setSearch("");
    navigate({ season, legend: "" });
  };
  const retry = () => {
    setFailure(null);
    setAttempt((value) => value + 1);
  };

  const failed = failure?.season === season;
  const shown = cache.seasons[season] ?? (failed ? null : cache.latest);
  const state = !valid
    ? "invalid"
    : failure?.unauthorized
      ? "unauthorized"
      : shown
        ? "ready"
        : failed
          ? "error"
          : "loading";

  const header = (titleSeason: string) => (
    <LeaderboardHeader
      titleSeason={titleSeason}
      season={titleSeason}
      seasons={[...new Set([currentSeason, titleSeason])].sort().reverse()}
      legend={legend}
      legends={legendOptions([], legend, Object.keys(art))}
      search={search}
      onSearch={setSearch}
      onLegend={onLegend}
      onSeason={onSeason}
    />
  );

  return (
    <div data-testid="leaderboard" data-state={state}>
      {state === "ready" && shown ? (
        <LeaderboardView
          key={shown.data.season}
          data={shown.data}
          art={art}
          now={shown.at}
          selectedSeason={season}
          legend={legend}
          search={search}
          offlineSince={online ? null : shown.at}
          refreshing={shown.data.season !== season}
          onSearch={setSearch}
          onLegend={onLegend}
          onSeason={onSeason}
          onClear={onClear}
        />
      ) : null}
      {state === "loading" ? (
        <>
          {header(season)}
          <LeaderboardSkeleton slow={slow} />
        </>
      ) : null}
      {state === "invalid" ? (
        <>
          {header(currentSeason)}
          <MissingSeason currentSeason={currentSeason} onSeason={onSeason} />
        </>
      ) : null}
      {state === "error" ? (
        <>
          {header(season)}
          <LeaderboardMessage
            alert
            icon="cup"
            testId="leaderboard-error"
            title="Couldn’t load the leaderboard"
            actions={
              <button
                type="button"
                className="btn btn-secondary"
                onClick={retry}
                data-testid="leaderboard-retry"
              >
                Try again
              </button>
            }
          >
            The server didn’t answer. Your filters are kept.
          </LeaderboardMessage>
        </>
      ) : null}
      {state === "unauthorized" ? (
        <>
          {header(season)}
          <LeaderboardMessage
            alert
            icon="user"
            testId="leaderboard-session-expired"
            title="Your session expired"
            actions={
              <a
                href={loginPathForPage()}
                className="btn btn-primary"
                data-testid="leaderboard-sign-in"
              >
                Sign in
              </a>
            }
          >
            Sign in again and you’ll come back to this page with the same filters.
          </LeaderboardMessage>
        </>
      ) : null}
    </div>
  );
}
