"use client";

/**
 * `/you/matches/[id]` (#1101, #1311): o link direto abre a mesma linha da lista,
 * já aberta. Partida inexistente e de outra conta respondem igual.
 */
import { ChevronLeft, Search, TriangleAlert, User, WifiOff } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useIsOnline } from "@/components/offline/OfflineProvider";
import { isUnauthorizedError, loginPathForPage, redirectToLogin } from "@/lib/auth/client";
import type { LegendArt } from "@/lib/sim/cards/legend-art";
import { fetchUserMatchDetail, isAbortError, type UserMatchDetail } from "../../you-data";
import { MatchRow, opponentName } from "../../you-matches";
import { FullState, Note } from "../../you-message";
import { MatchSkeleton } from "../../you-skeleton";
import styles from "../../you.module.css";

type State =
  | { readonly status: "loading" | "notfound" | "error" | "expired" }
  | { readonly status: "ready"; readonly match: UserMatchDetail; readonly at: number };

export function YouMatchDetail({
  matchId,
  art,
}: {
  readonly matchId: string;
  readonly art: LegendArt;
}) {
  const online = useIsOnline();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    fetchUserMatchDetail(matchId, controller.signal)
      .then((match) => setState({ status: "ready", match, at: Date.now() }))
      .catch((error: unknown) => {
        if (isAbortError(error)) return;
        if (isUnauthorizedError(error)) return setState({ status: "expired" });
        const missing = (error as { status?: number }).status === 404;
        setState({ status: missing ? "notfound" : "error" });
      });
    return () => controller.abort();
  }, [attempt, matchId]);

  useEffect(() => {
    if (state.status === "expired") redirectToLogin();
  }, [state.status]);

  const retry = () => {
    setState({ status: "loading" });
    setAttempt((value) => value + 1);
  };
  const offline = state.status === "error" && !online;

  return (
    <div
      className={styles.stack}
      data-testid="you-match-detail"
      data-state={offline ? "offline" : state.status}
    >
      <Link href="/you" className={`btn btn-ghost ${styles.bk}`} data-testid="you-match-back">
        <ChevronLeft aria-hidden="true" size={16} />
        All your matches
      </Link>
      <h1 className={styles.sr}>
        {state.status === "ready" ? `Match against ${opponentName(state.match)}` : "Match"}
      </h1>
      {state.status === "loading" ? <MatchSkeleton /> : null}
      {state.status === "ready" ? (
        <section className={`panel ${styles.ml}`}>
          <ul>
            <MatchRow
              match={state.match}
              art={art}
              now={state.at}
              detail={{ status: "ok", data: state.match }}
              onRetry={retry}
            />
          </ul>
        </section>
      ) : null}
      {offline ? (
        <FullState
          icon={WifiOff}
          testId="you-offline"
          title="You’re offline"
          text="Your rank and matches need internet. You can still play against the bot."
          actions={
            <button type="button" className="btn btn-secondary" onClick={retry}>
              Try again
            </button>
          }
        />
      ) : state.status === "error" ? (
        <Note
          kind="warn"
          icon={TriangleAlert}
          testId="you-match-error"
          action={
            <button type="button" className="btn btn-secondary" onClick={retry}>
              Try again
            </button>
          }
        >
          Couldn’t load this match.
        </Note>
      ) : null}
      {state.status === "notfound" ? (
        <FullState
          icon={Search}
          testId="you-match-not-found"
          title="Match not found"
          text="It doesn’t exist, or you weren’t one of the players."
          actions={
            <Link href="/you" className="btn btn-primary" data-testid="you-match-not-found-back">
              See your matches
            </Link>
          }
        />
      ) : null}
      {state.status === "expired" ? (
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
