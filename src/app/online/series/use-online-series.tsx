"use client";

/**
 * A melhor de 3 na mesa online (#1488): traduz a série que o servidor manda para
 * as telas de `practice/series` (só props) e diz qual delas mostrar. Fica montado
 * a sala inteira, para o rascunho do sideboard não se perder entre a janela de
 * resultado, a mesa e o prazo.
 */

import { useState } from "react";
import type { Seat } from "@/lib/sim/engine";
import type { RoomView, SeriesView } from "@/lib/sim/online";
import type { ConnectionStatus } from "@/lib/sim/online/connection";
import {
  useLog,
  useMatchController,
  usePresence,
  useSeries,
  useSeriesSecondsLeft,
  useSideboardDraft,
  useView,
} from "@/lib/sim/client/react";
import { findCatalogCard } from "@/lib/sim/cards";
import { InlineConfirmDialog } from "@/components/InlineConfirmDialog";
import { SideboardScreen } from "@/app/practice/series/sideboard-screen";
import { SeriesGameCard, SeriesOverCard } from "@/app/practice/series/series-result-card";
import type { SeriesGame, SeriesScore } from "@/app/practice/series/model";
import { endReason } from "@/app/practice/match-lifecycle";
import lifecycle from "@/app/practice/match-lifecycle.module.css";
import type { OnlineSeriesChrome } from "@/app/practice/match-table";
import { matchReplayPath } from "@/app/you/you-data";

const otherSeat = (seat: Seat): Seat => (seat === "p1" ? "p2" : "p1");

const OFFLINE_TEXT: Readonly<Partial<Record<ConnectionStatus, string>>> = {
  reconnecting: "Reconnecting…",
  connecting: "Connecting…",
  closed: "Offline",
};

function seriesGames(view: SeriesView, seat: Seat, replays: boolean): SeriesGame[] {
  const other = otherSeat(seat);
  return view.games
    .filter((game) => game.done)
    .map((game) => ({
      outcome: game.winner === null ? "draw" : game.winner === seat ? "won" : "lost",
      ...(game.points === undefined
        ? {}
        : { points: { you: game.points[seat], opponent: game.points[other] } }),
      ...(replays ? { replayHref: matchReplayPath(game.matchId) } : {}),
    }));
}

export interface OnlineSeriesInput {
  readonly seat: Seat;
  readonly room: RoomView;
  readonly connection: ConnectionStatus;
  readonly opponentName: string;
  /** Replays and history of this room's matches can be opened. */
  readonly history: boolean;
  /**
   * Why the room stopped ("This seat was opened in another tab."). The table has
   * its own place for it; the screens that replace or cover the table say it too.
   */
  readonly roomError?: string | null;
}

export interface OnlineSeriesScreens {
  /** Set in a best of 3: what the table shows of it. */
  readonly chrome?: OnlineSeriesChrome;
  /** The sideboard, which takes the place of the table. */
  readonly sideboard: React.ReactNode | null;
  /** The "Concede the series?" confirmation, when open. */
  readonly confirm: React.ReactNode | null;
}

export function useOnlineSeries({
  seat,
  room,
  connection,
  opponentName,
  history,
  roomError = null,
}: OnlineSeriesInput): OnlineSeriesScreens {
  const controls = useSeries();
  const draft = useSideboardDraft();
  const secondsLeft = useSeriesSecondsLeft();
  const presence = usePresence();
  const controller = useMatchController();
  const state = useView(seat);
  const log = useLog();
  /** The window whose result was left for the sideboard. */
  const [opened, setOpened] = useState<string | null>(null);
  const [conceding, setConceding] = useState<string | null>(null);

  const series = controls.series;
  if (series === null && room.bestOf !== 3) {
    return { sideboard: null, confirm: null };
  }

  const view = series?.view;
  const other = otherSeat(seat);
  const between = view?.phase === "between" ? view.between : undefined;
  const key = view === undefined ? "" : `${view.id}:${view.game}`;
  const score: SeriesScore = {
    you: view?.wins[seat] ?? 0,
    opponent: view?.wins[other] ?? 0,
  };
  const offline = OFFLINE_TEXT[connection] ?? null;
  const sending = series?.pending === "ready" || series?.pending === "unready";
  const ready = between?.ready[seat] === true;
  const error = roomError ?? series?.error ?? null;
  const concede = view !== undefined && view.phase !== "over" ? () => setConceding(view.id) : null;

  const confirm =
    view !== undefined && conceding === view.id && view.phase !== "over" ? (
      <InlineConfirmDialog
        label="Confirm concede series"
        testId="concede-series-confirm"
        message={`Concede the series? ${opponentName} wins the series. This can’t be undone.`}
        confirmLabel="Concede series"
        confirmDisabled={offline !== null}
        error={series?.error ?? null}
        onKeep={() => setConceding(null)}
        onConfirm={() => {
          if (controls.concede()) setConceding(null);
        }}
      />
    ) : null;

  const renderResult: OnlineSeriesChrome["result"]["render"] = ({
    onMinimize,
    onLeaveRoom,
    actions,
    ranked,
  }) => {
    if (view === undefined || view.phase === "game") {
      // The game is over and the server has not said what the series makes of it.
      return (
        <section
          className={`${lifecycle.lifecycle} ${lifecycle.result}`}
          data-testid="series-result"
          data-kind="updating"
        >
          <p role="status">Updating the series…</p>
          {roomError === null ? null : (
            <p className={lifecycle.error} role="alert">
              {roomError}
            </p>
          )}
          <button type="button" className={lifecycle.secondary} onClick={onLeaveRoom}>
            Leave room
          </button>
        </section>
      );
    }
    const games = seriesGames(view, seat, view.phase === "over" && history);
    if (view.phase === "over") {
      const won = view.winner === seat;
      return (
        <SeriesOverCard
          outcome={won ? "won" : "lost"}
          opponentName={opponentName}
          score={score}
          games={games}
          conceded={view.endedBy === "concede" ? (won ? "opponent" : "you") : null}
          ranked={ranked}
          actions={actions}
          error={roomError}
          onMinimize={onMinimize}
        />
      );
    }
    const last = games.at(-1);
    const outcome = last?.outcome ?? "draw";
    const reason =
      state.status.kind === "finished" && state.status.reason === "concede"
        ? outcome === "won"
          ? "Your opponent conceded."
          : "You conceded."
        : state.status.kind === "finished" && endReason(state, log) === "Victory Score reached"
          ? `${outcome === "won" ? "You" : opponentName} reached ${state.victoryScore} points.`
          : `${endReason(state, log)}.`;
    const battlefields = state.battlefields.flatMap((battlefield) => {
      const id = state.cards[battlefield.card]?.defId;
      const name = id === undefined ? undefined : controller.defs[id]?.name;
      return name === undefined
        ? []
        : [{ name, imageUrl: findCatalogCard(name)?.imageUrl ?? null }];
    });
    return (
      <SeriesGameCard
        key={key}
        game={games.length}
        outcome={outcome}
        opponentName={opponentName}
        reason={reason}
        score={score}
        games={games}
        battlefields={battlefields}
        chooser={between?.chooser == null ? null : between.chooser === seat ? "you" : "opponent"}
        next={between?.sideboarding === true ? "sideboard" : "game"}
        ready={ready}
        canUnready={controls.canUnready}
        sending={sending}
        offline={offline}
        error={error}
        notice={
          presence.seats[other].connected === false ? (
            <p className={lifecycle.muted} role="status">
              {opponentName} disconnected.
            </p>
          ) : undefined
        }
        onContinue={() => {
          if (between?.sideboarding === true) setOpened(key);
          else controls.ready({ swaps: [] });
        }}
        onUnready={() => controls.unready()}
        onConcede={concede ?? undefined}
        onMinimize={onMinimize}
      />
    );
  };

  const chrome: OnlineSeriesChrome = {
    // Between games the board behind is still the one just played.
    game: view === undefined ? 1 : view.phase === "between" ? view.game - 1 : view.game,
    score,
    ...(concede === null
      ? {}
      : {
          concede,
          // A refused send opens the confirmation, which shows why.
          concedeNow: () => {
            if (!controls.concede()) concede();
          },
        }),
    result: {
      render: renderResult,
      ...(view?.phase === "over"
        ? { chip: { won: view.winner === seat, you: score.you, opponent: score.opponent } }
        : {}),
    },
  };

  const sideboard =
    view !== undefined &&
    draft !== null &&
    between?.sideboarding === true &&
    (opened === key || ready) ? (
      <SideboardScreen
        game={view.game}
        opponentName={opponentName}
        score={score}
        opponent={
          between.ready[other]
            ? "ready"
            : presence.seats[other].connected === false
              ? "away"
              : "choosing"
        }
        secondsLeft={secondsLeft}
        draft={draft}
        ready={draft.ready}
        sending={sending}
        canUnready={controls.canUnready}
        offline={offline}
        error={error}
        onReady={() => draft.send()}
        onUnready={() => controls.unready()}
        onConcede={concede ?? undefined}
      />
    ) : null;

  return { chrome, sideboard, confirm };
}
