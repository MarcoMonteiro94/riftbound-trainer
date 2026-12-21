"use client";

/**
 * Resultado Ranked na tela de fim de jogo (#1177): pontos antes → depois com
 * contador animado, delta em destaque (verde vitória / vermelho derrota),
 * emblema e barra até o próximo rank, pico e jogos. A barra e o emblema usam
 * as faixas de `ranks.ts` (mesmo sem a #1178, o componente já recebe o rank
 * derivado dos pontos). Loading mantém o tamanho do painel; erro oferece o
 * leaderboard. `prefers-reduced-motion` pula contador e animações.
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { RANKED_RESULT_FALLBACK_ERROR, useRankedResult } from "@/lib/sim/client/react";
import { rankChange, rankFor, type RankTierId, type RankedResultView } from "@/lib/sim/online";
import styles from "./ranked-result.module.css";

export const RANKED_COUNT_DURATION_MS = 600;

const RANK_EMBLEM_MARKS: Readonly<Record<RankTierId, string>> = {
  rookie: "M12 10.4a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z",
  iron: "M7.5 14.5 12 8.5l4.5 6h-2.2L12 11.6l-2.3 2.9z",
  bronze: "M7.5 13.5 12 7.5l4.5 6h-2.2L12 10.6l-2.3 2.9z M7.5 16.5h9v1.4h-9z",
  silver: "M12 7.2 16 12l-4 4.8L8 12z",
  gold: "M12 5.8 18 12l-6 6.2L6 12zm0 2.8L9.4 12l2.6 2.9 2.6-2.9z",
  platinum: "M12 5.6 18 12l-6 6.4L6 12zm0 2.8L9.4 12l2.6 2.9 2.6-2.9z M12 8.3l1 1.2h-2z",
  emerald: "M12 5.8 18 12l-6 6.2L6 12zm0 3.2-2.3 3 2.3 2.6 2.3-2.6z",
  diamond:
    "M12 5.4 18.4 12 12 18.6 5.6 12zm0 2.6L8.2 12l3.8 3.8 3.8-3.8z M12 9.8 14.2 12 12 14.2 9.8 12z",
  master: "M6.8 15.5 8 8.6l4 3.1 4-3.1 1.2 6.9z M7 16.8h10v1.4H7z",
};

function RankEmblem({
  tierId,
  className,
}: {
  readonly tierId: RankTierId;
  readonly className?: string;
}) {
  return (
    <svg
      className={className}
      data-tier={tierId}
      viewBox="0 0 24 24"
      width="30"
      height="30"
      aria-hidden="true"
      focusable="false"
      fill="none"
    >
      <path
        d="M12 2.4 20 7v10l-8 4.6L4 17V7z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path
        d={RANK_EMBLEM_MARKS[tierId]}
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
      />
    </svg>
  );
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", update);
      return () => query.removeEventListener("change", update);
    }
    query.addListener(update);
    return () => query.removeListener(update);
  }, []);
  return reduced;
}

function nowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

interface AnimatedRating {
  readonly points: number;
  readonly progress: number;
}

function useAnimatedRating(
  result: RankedResultView | null,
  reduceMotion: boolean,
): AnimatedRating | null {
  const resultKey =
    result === null ? "" : `${result.matchId}:${result.previousRating}:${result.profile.rating}`;
  const startPoints = result?.previousRating ?? 0;
  const endPoints = result?.profile.rating ?? 0;
  const startProgress = result === null ? 0 : rankFor(result.previousRating).progress;
  const endProgress = result === null ? 0 : rankFor(result.profile.rating).progress;
  const [display, setDisplay] = useState<(AnimatedRating & { readonly key: string }) | null>(null);

  useEffect(() => {
    if (resultKey === "" || reduceMotion || startPoints === endPoints) return;
    if (typeof requestAnimationFrame !== "function") return;
    let frame = 0;
    const startedAt = nowMs();
    const tick = () => {
      const elapsed = nowMs() - startedAt;
      const t = Math.min(1, elapsed / RANKED_COUNT_DURATION_MS);
      if (t >= 1) {
        setDisplay({ key: resultKey, points: endPoints, progress: endProgress });
        return;
      }
      const eased = 1 - (1 - t) ** 3;
      setDisplay({
        key: resultKey,
        points: Math.round(startPoints + (endPoints - startPoints) * eased),
        progress: startProgress + (endProgress - startProgress) * eased,
      });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [resultKey, startPoints, endPoints, startProgress, endProgress, reduceMotion]);

  if (result === null || resultKey === "") return null;
  if (reduceMotion || startPoints === endPoints) {
    return { points: endPoints, progress: endProgress };
  }
  if (display !== null && display.key === resultKey) {
    return { points: display.points, progress: display.progress };
  }
  return { points: startPoints, progress: startProgress };
}

export function formatRatingDelta(delta: number): string {
  if (delta > 0) return `+${delta}`;
  if (delta < 0) return `\u2212${Math.abs(delta)}`;
  return "0";
}

function deltaSign(delta: number): "positive" | "negative" | "neutral" {
  return delta > 0 ? "positive" : delta < 0 ? "negative" : "neutral";
}

function RankedLoading() {
  return (
    <section
      className={styles.ranked}
      data-testid="ranked-result"
      data-state="loading"
      aria-busy="true"
      aria-label="Ranked rating"
    >
      <div className={styles.head}>
        <span className={`${styles.emblemBox} ${styles.skeletonEmblem}`} aria-hidden="true" />
        <div className={styles.main}>
          <p className={styles.kicker}>Ranked</p>
          <p className={styles.loadingLine} role="status" data-testid="ranked-result-loading">
            Updating rating…
          </p>
        </div>
        <span className={`${styles.deltaSkeleton} ${styles.skeletonPulse}`} aria-hidden="true" />
      </div>
      <div className={styles.rankLine} aria-hidden="true">
        <span className={`${styles.skeletonText} ${styles.skeletonTier}`} />
        <span className={`${styles.skeletonText} ${styles.skeletonNext}`} />
      </div>
      <div className={`${styles.track} ${styles.skeletonTrack}`} aria-hidden="true" />
      <p className={`${styles.meta} ${styles.skeletonMeta}`} aria-hidden="true">
        <span className={`${styles.skeletonText} ${styles.skeletonMetaItem}`} />
        <span className={`${styles.skeletonText} ${styles.skeletonMetaItem}`} />
      </p>
    </section>
  );
}

function RankedError({ message }: { readonly message: string }) {
  return (
    <section
      className={`${styles.ranked} ${styles.errorState}`}
      data-testid="ranked-result"
      data-state="error"
      role="alert"
      aria-label="Ranked rating"
    >
      <div className={styles.head}>
        <span className={`${styles.emblemBox} ${styles.emblemMuted}`} aria-hidden="true">
          <RankEmblem tierId="rookie" className={styles.emblem} />
        </span>
        <div className={styles.main}>
          <p className={styles.kicker}>Ranked</p>
          <p className={styles.errorTitle} data-testid="ranked-result-error">
            Rating update unavailable
          </p>
        </div>
      </div>
      <p className={styles.errorHint}>
        {message || RANKED_RESULT_FALLBACK_ERROR} Your match result is final.
      </p>
      <Link
        href="/leaderboard"
        className={styles.leaderboardLink}
        data-testid="ranked-result-leaderboard"
      >
        View leaderboard
      </Link>
    </section>
  );
}

export function OnlineRankedResult() {
  const state = useRankedResult();
  const reduceMotion = useReducedMotion();
  const result = state.status === "ready" ? state.result : null;
  const animated = useAnimatedRating(result, reduceMotion);

  if (state.status === "loading") return <RankedLoading />;
  if (state.status === "error" || state.result === null) {
    return <RankedError message={state.error ?? ""} />;
  }

  const profile = state.result.profile;
  const change = rankChange(state.result.previousRating, profile.rating);
  const delta = change.delta;
  const sign = deltaSign(delta);
  const deltaText = formatRatingDelta(delta);
  const toTier = change.to.tier;
  const toNext =
    change.to.next === null ? "Top rank" : `${change.to.pointsToNext} to ${change.to.next.name}`;
  const points = animated?.points ?? profile.rating;
  const progress = animated?.progress ?? change.to.progress;
  const progressPercent = Math.round(Math.min(1, Math.max(0, progress)) * 100);
  const changeText =
    change.direction === "promoted"
      ? `Promoted to ${toTier.name}!`
      : change.direction === "demoted"
        ? `Demoted to ${toTier.name}`
        : null;
  const deltaAria =
    delta > 0
      ? `Rating +${delta}`
      : delta < 0
        ? `Rating \u2212${Math.abs(delta)}`
        : "Rating unchanged";

  return (
    <section
      className={styles.ranked}
      data-testid="ranked-result"
      data-state="ready"
      data-change={change.direction}
      aria-label={`Ranked rating: ${state.result.previousRating} to ${profile.rating}, ${deltaText}`}
    >
      <p className={styles.srOnly} role="status">
        Rating {state.result.previousRating} to {profile.rating}, {deltaText}. {toTier.name} rank,{" "}
        {toNext}. {changeText ?? ""}
      </p>
      <div className={styles.head}>
        <span
          className={styles.emblemBox}
          data-tier={toTier.id}
          data-change={change.direction}
          key={toTier.id}
        >
          <RankEmblem tierId={toTier.id} className={styles.emblem} />
        </span>
        <div className={styles.main}>
          <p className={styles.kicker}>Ranked</p>
          <p className={styles.points}>
            <span className={styles.previous} data-testid="ranked-result-previous">
              {state.result.previousRating}
            </span>
            <span className={styles.arrow} aria-hidden="true">
              →
            </span>
            <span className={styles.current} data-testid="ranked-result-rating">
              {points}
            </span>
          </p>
        </div>
        <span
          className={styles.delta}
          data-sign={sign}
          data-testid="ranked-result-delta"
          aria-label={deltaAria}
        >
          {deltaText}
        </span>
      </div>
      <div className={styles.rankLine}>
        <span className={styles.tierName} data-testid="ranked-result-tier">
          {toTier.name}
        </span>
        <span className={styles.nextLabel} data-testid="ranked-result-next">
          {toNext}
        </span>
      </div>
      {changeText === null ? null : (
        <p
          className={`${styles.change} ${change.direction === "promoted" ? styles.promoted : styles.demoted}`}
          data-testid="ranked-result-change"
          role="status"
        >
          {changeText}
        </p>
      )}
      <div
        className={styles.track}
        role="progressbar"
        aria-label={`Progress toward ${change.to.next?.name ?? "the top rank"}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progressPercent}
        data-testid="ranked-result-progress"
      >
        <span className={styles.fill} style={{ width: `${progress * 100}%` }} />
      </div>
      <p className={styles.meta} data-testid="ranked-result-meta">
        <span>Peak {profile.peakRating}</span>
        <span>Games {profile.games}</span>
      </p>
    </section>
  );
}
