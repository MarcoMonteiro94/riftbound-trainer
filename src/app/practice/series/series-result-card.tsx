"use client";

/**
 * A janela entre dois jogos e o fim da série (#1488), no mesmo cartão do
 * resultado de um jogo. Só props: a tela online (e, na #1498, a do bot) diz o
 * que aconteceu e o que os botões fazem.
 */

import { Play } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CardImage } from "@/components/cards";
import { SeriesMarks } from "@/components/series/series-marks";
import { useFocusOnMount, useResultDialog } from "../match-lifecycle";
import lifecycle from "../match-lifecycle.module.css";
import {
  gameLabel,
  OUTCOME_TEXT,
  pointsText,
  scoreText,
  stripCells,
  type SeriesGame,
  type SeriesScore,
} from "./model";
import styles from "./series-result.module.css";

/** The window goes on by itself after this long. */
export const AUTO_CONTINUE_SECONDS = 12;

export interface SeriesGameCardProps {
  /** The game that just ended. */
  readonly game: number;
  readonly outcome: SeriesGame["outcome"];
  readonly opponentName: string;
  /** How it ended ("You reached 8 points."). */
  readonly reason: string;
  readonly score: SeriesScore;
  readonly games: readonly SeriesGame[];
  /** The battlefields of this game. */
  readonly battlefields: readonly { readonly name: string; readonly imageUrl: string | null }[];
  /** Who chooses the turn order next game; null after a draw. */
  readonly chooser: "you" | "opponent" | null;
  /** Whether the next step is the sideboard or the next game. */
  readonly next: "sideboard" | "game";
  readonly ready: boolean;
  readonly canUnready: boolean;
  readonly sending: boolean;
  /** Why nothing can be sent now ("Reconnecting…"); null when connected. */
  readonly offline: string | null;
  readonly error: string | null;
  readonly notice?: ReactNode;
  /** False where there is no clock (against the bot): only the button goes on. */
  readonly autoContinue?: boolean;
  /** Takes the last move of the finished game back; only against the bot. */
  readonly onUndo?: () => void;
  readonly onContinue: () => void;
  readonly onUnready: () => void;
  readonly onConcede?: () => void;
  readonly onMinimize?: () => void;
}

/** Seconds left before the window goes on; holds while `paused`. */
function useAutoContinue(paused: boolean, onContinue: () => void): number {
  const [left, setLeft] = useState(AUTO_CONTINUE_SECONDS);
  const run = useRef(onContinue);
  useEffect(() => {
    run.current = onContinue;
  });
  useEffect(() => {
    if (paused || left === 0) return;
    const timer = setTimeout(() => {
      setLeft(left - 1);
      if (left === 1) run.current();
    }, 1000);
    return () => clearTimeout(timer);
  }, [paused, left]);
  return left;
}

function Shell({
  outcome,
  overline,
  title,
  kind,
  onMinimize,
  children,
}: {
  readonly outcome: SeriesGame["outcome"];
  readonly overline: string;
  readonly title: ReactNode;
  readonly kind: "game" | "over";
  readonly onMinimize?: () => void;
  readonly children: ReactNode;
}) {
  const heading = useFocusOnMount<HTMLHeadingElement>();
  const dialog = useResultDialog();
  const tone = outcome === "won" ? lifecycle.resultWin : lifecycle.resultLoss;
  return (
    <section
      ref={dialog}
      className={`${lifecycle.lifecycle} ${lifecycle.result} ${tone} ${styles.card}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="series-result-title"
      data-testid="series-result"
      data-kind={kind}
      data-outcome={outcome}
      onKeyDown={(event) => {
        if (event.key === "Escape" && onMinimize) {
          event.stopPropagation();
          onMinimize();
        }
      }}
    >
      <div className={`${lifecycle.resultHead} ${styles.head}`}>
        <span className={lifecycle.resultMark} aria-hidden="true" />
        <div className={lifecycle.resultHeading}>
          <p className={lifecycle.resultOverline}>{overline}</p>
          <h2 id="series-result-title" className={lifecycle.title} ref={heading} tabIndex={-1}>
            {title}
          </h2>
        </div>
        {onMinimize && (
          <button
            type="button"
            className={lifecycle.resultMinimize}
            onClick={onMinimize}
            aria-label="View board"
            title="View board (Esc)"
          >
            <span aria-hidden="true">View board</span>
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

const OVERLINE: Readonly<Record<SeriesGame["outcome"], string>> = {
  won: "Victory",
  lost: "Defeat",
  draw: "Draw",
};

export function SeriesGameCard(props: SeriesGameCardProps) {
  const {
    game,
    outcome,
    opponentName,
    score,
    chooser,
    next,
    ready,
    canUnready,
    sending,
    offline,
    error,
    battlefields,
  } = props;
  const title =
    outcome === "draw"
      ? `Game ${game} is a draw`
      : outcome === "won"
        ? `You win game ${game}`
        : `${opponentName} wins game ${game}`;
  const { autoContinue = true } = props;
  const left = useAutoContinue(
    !autoContinue || ready || sending || offline !== null,
    props.onContinue,
  );
  const action = next === "sideboard" ? "Go to sideboard" : "Play the next game";
  const cells = stripCells(props.games, score);
  return (
    <Shell
      kind="game"
      outcome={outcome}
      overline={`Game ${game} complete · ${OVERLINE[outcome]}`}
      title={title}
      onMinimize={props.onMinimize}
    >
      <div className={styles.facts}>
        <p className={styles.reason}>
          {outcome === "draw"
            ? "Nobody gets a win. Same player starts, no sideboarding."
            : props.reason}
        </p>
        <div className={styles.series}>
          <p className={styles.seriesScore} aria-label="Series score" role="group">
            <span className={styles.label}>Series</span>
            <span>You</span>
            <SeriesMarks wins={score.you} side="you" />
            <b data-testid="series-score">{scoreText(score)}</b>
            <SeriesMarks wins={score.opponent} side="opponent" />
            <span className={styles.name} title={opponentName}>
              {opponentName}
            </span>
          </p>
          <ol className={styles.strip} aria-label="Games">
            {cells.map((cell) => (
              <li key={cell.game} data-tone={cell.tone}>
                <small>Game {cell.game}</small>
                <b>{cell.text}</b>
              </li>
            ))}
          </ol>
        </div>
      </div>
      <div className={styles.rest}>
        {battlefields.length === 0 ? null : (
          <p className={styles.battlefields}>
            <span>
              {battlefields.map((battlefield, index) => (
                <CardImage
                  key={`${battlefield.name}:${index}`}
                  src={battlefield.imageUrl}
                  alt={battlefield.name}
                  sizes="58px"
                  landscape
                  frameClassName={styles.battlefield}
                  fallback={<span className={styles.battlefield}>{battlefield.name}</span>}
                />
              ))}
            </span>
            <small>
              {outcome === "draw"
                ? "Both battlefields can be played again."
                : "These two battlefields are out for the rest of the series."}
            </small>
          </p>
        )}
        {chooser === null ? null : (
          <p className={styles.chooser}>
            {chooser === "you"
              ? `You lost, so you choose who goes first in ${gameLabel(game + 1)
                  .replace(/ of 3$/, "")
                  .toLowerCase()}.`
              : `${opponentName} lost, so they choose who goes first.`}
          </p>
        )}
        {props.notice}
        <div className={lifecycle.resultActions}>
          {ready ? (
            <>
              <p className={styles.waiting} role="status">
                You’re ready. Waiting for {opponentName}.
              </p>
              {canUnready ? (
                <button
                  type="button"
                  className={`${lifecycle.secondary} ${lifecycle.resultPrimary}`}
                  disabled={sending || offline !== null}
                  onClick={props.onUnready}
                >
                  Change again
                </button>
              ) : null}
            </>
          ) : (
            <button
              type="button"
              className={`${lifecycle.primary} ${lifecycle.resultPrimary}`}
              data-primary="true"
              data-testid="series-continue"
              aria-label={action}
              disabled={sending || (next === "game" && offline !== null)}
              onClick={props.onContinue}
            >
              {sending ? "Sending…" : action}
              {!autoContinue || sending || offline !== null ? null : (
                <span className={styles.countdown} aria-hidden="true">
                  {left}
                </span>
              )}
            </button>
          )}
          {offline === null ? null : (
            <p className={styles.waiting} role="status">
              {offline}
            </p>
          )}
          {error === null ? null : (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
          {props.onUndo === undefined ? null : (
            <button type="button" className={lifecycle.secondary} onClick={props.onUndo}>
              Undo
            </button>
          )}
          {props.onConcede === undefined ? null : (
            <button
              type="button"
              className={lifecycle.secondary}
              aria-haspopup="dialog"
              disabled={offline !== null}
              onClick={props.onConcede}
            >
              Concede series
            </button>
          )}
        </div>
      </div>
    </Shell>
  );
}

export interface SeriesOverCardProps {
  readonly outcome: "won" | "lost";
  readonly opponentName: string;
  readonly score: SeriesScore;
  readonly games: readonly SeriesGame[];
  /** Who gave the series up; null when it was decided by games. */
  readonly conceded: "you" | "opponent" | null;
  readonly ranked?: ReactNode;
  /** Rematch, history and leave: the same actions as after a single game. */
  readonly actions: ReactNode;
  /** Why the actions may not work any more. */
  readonly error?: string | null;
  readonly onMinimize?: () => void;
}

export function SeriesOverCard({
  outcome,
  opponentName,
  score,
  games,
  conceded,
  ranked,
  actions,
  error = null,
  onMinimize,
}: SeriesOverCardProps) {
  return (
    <Shell
      kind="over"
      outcome={outcome}
      overline={`Match complete · ${OVERLINE[outcome]}`}
      title={
        <>
          {outcome === "won" ? "You win the series" : `${opponentName} wins the series`}{" "}
          <span className={styles.final} data-testid="series-score">
            {/* The sentence names the winner, so the winner's games come first. */}
            {outcome === "won"
              ? scoreText(score)
              : scoreText({ you: score.opponent, opponent: score.you })}
          </span>
        </>
      }
      onMinimize={onMinimize}
    >
      <div className={styles.facts}>
        {conceded === null ? null : (
          <p className={styles.reason}>
            {conceded === "you"
              ? "You conceded the series."
              : `${opponentName} conceded the series.`}
          </p>
        )}
        {games.length === 0 ? null : (
          <ol className={styles.games} aria-label="Games">
            {games.map((played, index) => (
              <li key={index} data-tone={played.outcome}>
                <small>Game {index + 1}</small>
                <b>{OUTCOME_TEXT[played.outcome]}</b>
                <span>{pointsText(played.points)}</span>
                {played.replayHref === undefined ? (
                  <span />
                ) : (
                  <Link href={played.replayHref} aria-label={`Watch replay of game ${index + 1}`}>
                    <Play aria-hidden="true" size={14} />
                    Replay
                  </Link>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
      {ranked === undefined ? null : <div className={styles.ranked}>{ranked}</div>}
      <div className={`${styles.rest} ${lifecycle.resultActions}`}>
        {error === null ? null : (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        {actions}
      </div>
    </Shell>
  );
}
