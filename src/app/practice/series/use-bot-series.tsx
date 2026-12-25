"use client";

/**
 * A melhor de 3 contra o bot na mesa (#1498): as telas da #1488 sobre o
 * registro local da série. O bot não troca cartas e já está pronto.
 */

import Link from "next/link";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { InlineConfirmDialog } from "@/components/InlineConfirmDialog";
import { readTrainingReplay } from "@/lib/offline/replays";
import { clearActiveMatch, readActiveMatch } from "@/lib/sim/client";
import {
  concedeLocalSeries,
  localSeries,
  nextLocalGame,
  type LocalSeriesRecord,
} from "@/lib/sim/client/local-series";
import { useLooseSideboard } from "@/lib/sim/client/react/sideboard";
import { changesOf, draftResult } from "@/lib/sim/client/sideboard-draft";
import { seriesWins } from "@/lib/sim/online/series";
import type { SideboardChanges } from "@/lib/sim/cards";
import { trainingReplayPath } from "@/app/you/you-data";
import lifecycle from "../match-lifecycle.module.css";
import type { SeriesChrome } from "../match-table";
import type { BotGame } from "./bot-series";
import { gameBattlefields, gameReason } from "./game-summary";
import type { SeriesGame, SeriesScore } from "./model";
import { SeriesGameCard, SeriesOverCard } from "./series-result-card";
import { SideboardScreen } from "./sideboard-screen";

const OPPONENT = "Bot";

/** The games of the series whose replay is stored; read again after each save. */
function useStoredReplays(ids: readonly string[], saved: number): ReadonlySet<string> {
  const [stored, setStored] = useState<ReadonlySet<string>>(new Set());
  const list = ids.join(" ");
  useEffect(() => {
    if (list === "") return;
    let live = true;
    void Promise.all(
      list.split(" ").map(async (id) => ((await readTrainingReplay(id)) === null ? null : id)),
    )
      .then((found) => {
        if (live) setStored(new Set(found.filter((id) => id !== null)));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [list, saved]);
  return stored;
}

export interface BotSeriesScreens {
  readonly chrome: SeriesChrome;
  /** The sideboard, which takes the place of the table. */
  readonly sideboard: React.ReactNode | null;
  /** The "Concede the series?" confirmation, when open. */
  readonly confirm: React.ReactNode | null;
}

export interface BotSeriesInput {
  readonly game: BotGame | null;
  /** Counts the replays saved so far, to read the links again. */
  readonly replaysSaved: number;
  /** The next game is in the record: put it on the table. */
  readonly onNextGame: () => void;
  /** "Rematch": a new series with a new shuffle. */
  readonly onRematch: () => void;
}

const noRecord = () => null;

export function useBotSeries({
  game,
  replaysSaved,
  onNextGame,
  onRematch,
}: BotSeriesInput): BotSeriesScreens | null {
  const store = game?.store ?? null;
  const subscribe = useCallback(
    (listener: () => void): (() => void) => store?.subscribe(listener) ?? (() => {}),
    [store],
  );
  const read: () => LocalSeriesRecord | null = store === null ? noRecord : store.get;
  const record = useSyncExternalStore(subscribe, read, read);
  const [conceding, setConceding] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const series = record === null ? null : localSeries(record);
  const between = series !== null && series.winner === null ? series.between : null;
  const next = series === null ? 0 : series.games.length + 1;
  const draft = useLooseSideboard(
    between?.sideboarding ? series!.lists.p1 : undefined,
    between?.sideboarding ? series!.lists.p1 : undefined,
    `${series?.id}:${next}`,
    false,
  );
  const replays = useStoredReplays(
    series !== null && series.winner !== null ? series.games.map((one) => one.matchId) : [],
    replaysSaved,
  );

  if (game === null || record === null || series === null) return null;

  const wins = seriesWins(series);
  const score: SeriesScore = { you: wins.p1, opponent: wins.p2 };
  const over = series.winner !== null;

  const advance = (changes: SideboardChanges) => {
    const result = nextLocalGame(game.store.get(), changes);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setError(null);
    game.store.set(result.record);
    onNextGame();
  };

  const giveUp = () => {
    setConceding(null);
    const running = game.store.get().ended === null;
    game.store.set(concedeLocalSeries(game.store.get(), "p1"));
    if (running) {
      // Ends the running game; scoring it ends the series.
      game.controller.dispatch({ type: "concede", seat: "p1" });
      return;
    }
    if (readActiveMatch()?.key === game.persist().key) clearActiveMatch();
  };

  const concede = over ? undefined : () => setConceding(series.id);

  const confirm =
    conceding === series.id && !over ? (
      <InlineConfirmDialog
        label="Confirm concede series"
        testId="concede-series-confirm"
        message={`Concede the series? ${OPPONENT} wins the series. This can’t be undone.`}
        confirmLabel="Concede series"
        onKeep={() => setConceding(null)}
        onConfirm={giveUp}
      />
    ) : null;

  const games: SeriesGame[] = series.games.flatMap(({ matchId, result }) =>
    result === null
      ? []
      : [
          {
            outcome: result.winner === null ? "draw" : result.winner === "p1" ? "won" : "lost",
            ...(result.points === undefined
              ? {}
              : { points: { you: result.points.p1, opponent: result.points.p2 } }),
            ...(over && replays.has(matchId) ? { replayHref: trainingReplayPath(matchId) } : {}),
          },
        ],
  );

  const renderResult: SeriesChrome["result"]["render"] = ({ onMinimize }) => {
    if (series.winner !== null) {
      const won = series.winner === "p1";
      return (
        <SeriesOverCard
          outcome={won ? "won" : "lost"}
          opponentName={OPPONENT}
          score={score}
          games={games}
          conceded={series.endedBy === "concede" ? (won ? "opponent" : "you") : null}
          onMinimize={onMinimize}
          actions={
            <>
              <button
                type="button"
                className={`${lifecycle.primary} ${lifecycle.resultPrimary}`}
                data-primary="true"
                title="Same decks, new shuffle"
                onClick={onRematch}
              >
                Rematch
              </button>
              <div className={lifecycle.resultSecondary} data-testid="result-secondary">
                <Link href="/play#saved-decks" className={lifecycle.secondary}>
                  Change deck
                </Link>
                <Link href="/play" className={lifecycle.secondary}>
                  Back to Play
                </Link>
              </div>
            </>
          }
        />
      );
    }
    const state = game.controller.getView("p1");
    const last = games.at(-1);
    // The table shows the finished game a moment before it is scored.
    if (between === null || last === undefined) return null;
    const chooser = series.games.at(-1)?.result?.winner;
    return (
      <SeriesGameCard
        key={`${series.id}:${next}`}
        game={games.length}
        outcome={last.outcome}
        opponentName={OPPONENT}
        reason={gameReason(state, game.controller.getLog(), last.outcome, OPPONENT)}
        score={score}
        games={games}
        battlefields={gameBattlefields(state, game.controller.defs)}
        chooser={chooser == null ? null : chooser === "p2" ? "you" : "opponent"}
        next={between.sideboarding ? "sideboard" : "game"}
        ready={false}
        canUnready={false}
        sending={false}
        offline={null}
        error={error}
        // Training, no clock: the table can be read, and a loss on points taken back.
        autoContinue={false}
        onUndo={
          last.outcome === "lost" && game.controller.canUndo()
            ? () => game.controller.undo()
            : undefined
        }
        onContinue={() => {
          if (between.sideboarding) game.store.set({ ...game.store.get(), sideboardOpen: true });
          else advance({ swaps: [] });
        }}
        onUnready={() => {}}
        onConcede={concede}
        onMinimize={onMinimize}
      />
    );
  };

  const chrome: SeriesChrome = {
    game: series.games.length,
    score,
    ...(concede === undefined ? {} : { concede, concedeNow: giveUp }),
    result: {
      render: renderResult,
      ...(over ? { chip: { won: series.winner === "p1", ...score } } : {}),
    },
  };

  const sideboard =
    record.sideboardOpen && draft !== null ? (
      <SideboardScreen
        game={next}
        opponentName={OPPONENT}
        score={score}
        opponent="ready"
        secondsLeft={null}
        draft={draft}
        ready={false}
        sending={false}
        canUnready={false}
        offline={null}
        error={error}
        onReady={() => {
          if (draftResult(draft.list, draft.draft).ok) {
            advance(changesOf(draft.list, draft.draft));
          }
        }}
        onUnready={() => {}}
        onConcede={concede}
      />
    ) : null;

  return { chrome, sideboard, confirm };
}
