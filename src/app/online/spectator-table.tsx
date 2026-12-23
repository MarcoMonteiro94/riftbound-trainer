"use client";

/**
 * Mesa do espectador `/online/watch/[code]` (F7 I9c, #929): a mesma mesa de
 * uma partida contra o bot (`Table` + `match-table` shell + `TurnLog`), em
 * modo somente-leitura. Sem mão própria, sem controles de ação, com o nome dos
 * jogadores (#1366, "Player 1/2" só sem nome) e o resultado sobre o board.
 */

import { useUpdateHold } from "@/components/offline/use-update-hold";
import Link from "next/link";
import { useState } from "react";
import type { GamePhase, GameState, Seat } from "@/lib/sim/engine";
import type { RoomView } from "@/lib/sim/online";
import type { ConnectionStatus } from "@/lib/sim/online/connection";
import { buildTableView, type LogEntry, type SeatNames } from "@/lib/sim/client";
import { playerTurnNumber } from "@/lib/sim/client/turn-number";
import {
  useSpectatorSnapshot,
  type SpectatorSnapshot,
} from "@/lib/sim/client/react/online-spectate";
import { Table } from "@/components/table/Table";
import { PlayerNamesProvider } from "@/components/table/player-names";
import { useBoardCanvas } from "@/components/table/use-board-canvas";
import { useSpectatorSeatPlates } from "./slots/online-plates";
import { TurnLog } from "@/app/practice/turn-log";
import { endReason } from "@/app/practice/match-lifecycle";
import {
  deriveSpotlight,
  showdownBattlefieldName,
  type SpotlightState,
} from "@/lib/sim/client/online/focus-cues";
import { FocusHero, SpotlightChip } from "@/components/focus/Spotlight";
import matchStyles from "@/app/practice/match-table.module.css";
import watchStyles from "./online-watch.module.css";

const PHASES: Readonly<Record<GamePhase, string>> = {
  awaken: "Awaken",
  beginning: "Beginning",
  channel: "Channel",
  draw: "Draw",
  main: "Main",
  ending: "Ending",
};

const otherSeat = (seat: Seat): Seat => (seat === "p1" ? "p2" : "p1");

function turnStatus(view: GameState, names: SeatNames): string {
  if (view.status.kind === "finished") return "Game over";
  const phase = view.turn.phase;
  if (phase === "battlefield") return "Choose battlefield";
  if (phase === "turnOrder") return "Turn order";
  if (phase === "mulligan") {
    const pending = view.turn.mulliganPending;
    return `Mulligan · ${names.p1} ${pending.p1 ? "choosing" : "locked in"} · ${names.p2} ${
      pending.p2 ? "choosing" : "locked in"
    }`;
  }
  if (phase === "ready") return "Ready to start";
  return `Turn ${playerTurnNumber(view.turn)} · ${names[view.turn.turnPlayer]} · ${PHASES[phase]} phase`;
}

function turnHeading(
  view: GameState,
  names: SeatNames,
): { readonly title: string; readonly detail: string } {
  if (view.status.kind === "finished") return { title: "Game over", detail: "Match complete" };
  const phase = view.turn.phase;
  const number = playerTurnNumber(view.turn);
  if (phase === "battlefield") return { title: "Battlefields", detail: "Setup" };
  if (phase === "turnOrder") return { title: "Turn order", detail: "Setup" };
  if (phase === "mulligan") return { title: "Mulligan", detail: "Setup" };
  if (phase === "ready") return { title: "Ready to start", detail: "Setup" };
  return {
    title: `Turn ${number}`,
    detail: `${names[view.turn.turnPlayer]} · ${PHASES[phase]} phase`,
  };
}

export function ConnectionBanner({ connection }: { readonly connection: ConnectionStatus }) {
  if (connection === "connected") return null;
  const text =
    connection === "reconnecting"
      ? "Reconnecting…"
      : connection === "connecting"
        ? "Connecting…"
        : "Offline";
  return (
    <p
      className={matchStyles.onlineBanner}
      role="status"
      data-testid="watch-connection-banner"
      data-connection={connection}
    >
      {text}
    </p>
  );
}

function PresenceNotices({
  disconnected,
  names,
}: {
  readonly disconnected: readonly Seat[];
  readonly names: SeatNames;
}) {
  if (disconnected.length === 0) return null;
  return (
    <>
      {disconnected.map((seat) => (
        <p
          key={seat}
          className={matchStyles.onlineBanner}
          role="status"
          data-testid={`watch-presence-${seat}`}
          data-state="disconnected"
        >
          {names[seat]} disconnected. Waiting for them to reconnect…
        </p>
      ))}
    </>
  );
}

export interface WatchBackLink {
  readonly href: string;
  readonly label: string;
}

function WatchResult({
  view,
  log,
  victoryScore,
  names,
  backLink,
}: {
  readonly names: SeatNames;
  readonly backLink?: WatchBackLink;
  readonly view: GameState;
  readonly log: readonly LogEntry[];
  readonly victoryScore: number;
}) {
  if (view.status.kind !== "finished") return null;
  const winner = view.status.winner;
  const loser = otherSeat(winner);
  const reason =
    view.status.reason === "concede" ? `${names[loser]} conceded.` : `${endReason(view, log)}.`;
  return (
    <div className={watchStyles.resultLayer}>
      <section
        className={watchStyles.resultCard}
        data-testid="watch-result"
        data-outcome={winner}
        aria-labelledby="watch-result-title"
      >
        <p className={watchStyles.kicker}>Match complete</p>
        <h2 id="watch-result-title" className={watchStyles.resultTitle}>
          {names[winner]} wins
        </h2>
        <p className={watchStyles.resultReason}>{reason}</p>
        <p className={watchStyles.resultScore}>
          Final score: {names.p1} {view.players.p1.points} – {view.players.p2.points} {names.p2} ·
          First to {victoryScore}
        </p>
        {backLink ? (
          <Link href={backLink.href} className="btn btn-primary" data-testid="watch-result-back">
            {backLink.label}
          </Link>
        ) : null}
      </section>
    </div>
  );
}

function SpectatorHeader({
  room,
  view,
  victoryScore,
  logOpen,
  onToggleLog,
  spotlight,
  names,
}: {
  readonly names: SeatNames;
  readonly room: RoomView;
  readonly view: GameState;
  readonly victoryScore: number;
  readonly logOpen: boolean;
  readonly onToggleLog: () => void;
  readonly spotlight: SpotlightState | null;
}) {
  const status = turnStatus(view, names);
  const heading = turnHeading(view, names);
  const side =
    view.status.kind === "finished"
      ? null
      : view.turn.phase === "battlefield" ||
          view.turn.phase === "turnOrder" ||
          view.turn.phase === "mulligan" ||
          view.turn.phase === "ready"
        ? null
        : view.turn.turnPlayer === "p1"
          ? "self"
          : "other";
  const p1Points = view.players.p1.points;
  const p2Points = view.players.p2.points;
  return (
    <header
      className={`${matchStyles.header} ${watchStyles.watchHeader}`}
      data-testid="spectator-header"
      data-turn={side ?? undefined}
      data-phase={view.status.kind === "finished" ? "over" : view.turn.phase}
    >
      <div
        className={`${matchStyles.turnBlock} ${watchStyles.turnBlock}`}
        data-testid="turn-block"
        data-title={heading.title}
        data-detail={heading.detail}
        aria-hidden="true"
      >
        <span className={matchStyles.turnBar} />
        <span className={matchStyles.turnText}>
          <span className={matchStyles.turnTitle} data-title={heading.title} />
          <span className={matchStyles.turnDetail} data-detail={heading.detail} />
        </span>
      </div>
      <Link
        href="/online"
        className={`${matchStyles.back} ${watchStyles.back}`}
        aria-label="Back to online"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18">
          <path d="m15 18-6-6 6-6" fill="none" stroke="currentColor" strokeWidth="2" />
        </svg>
        Online
      </Link>
      <h1 className={`${matchStyles.title} ${watchStyles.title}`}>Watch room</h1>
      <div
        className={`${matchStyles.status} ${watchStyles.status} ${watchStyles.chipSlot}`}
        data-testid="spectator-focus"
        data-focus-status={spotlight?.status}
        data-focus-actor={spotlight?.actor ?? "none"}
      >
        {spotlight !== null ? <SpotlightChip state={spotlight} /> : <span>{status}</span>}
      </div>
      <p
        className={watchStyles.srStatus}
        aria-live="polite"
        aria-atomic="true"
        data-testid="watch-status"
      >
        {spotlight !== null ? spotlight.announcement : status}
      </p>
      <div className={`${matchStyles.score} ${watchStyles.score}`} aria-label="Score">
        <span
          className={`${matchStyles.scoreSide} ${p1Points > p2Points ? matchStyles.scoreLeading : ""}`}
          role="group"
          aria-label={`${names.p1}: ${p1Points} of ${victoryScore} points`}
        >
          <span className={`${matchStyles.scoreWho} ${watchStyles.scoreName}`} title={names.p1}>
            {names.p1}
          </span>
          <b className={matchStyles.scoreValue}>{p1Points}</b>
        </span>
        <span className={matchStyles.scoreSep} aria-hidden="true">
          –
        </span>
        <span
          className={`${matchStyles.scoreSide} ${p2Points > p1Points ? matchStyles.scoreLeading : ""}`}
          role="group"
          aria-label={`${names.p2}: ${p2Points} of ${victoryScore} points`}
        >
          <b className={matchStyles.scoreValue}>{p2Points}</b>
          <span className={`${matchStyles.scoreWho} ${watchStyles.scoreName}`} title={names.p2}>
            {names.p2}
          </span>
        </span>
        <span className={matchStyles.victory}>First to {victoryScore}</span>
      </div>
      <span className={`${matchStyles.source} ${watchStyles.source}`} data-testid="watch-room-code">
        {room.code}
      </span>
      <span className={`${matchStyles.seat} ${watchStyles.seat}`}>Spectator</span>
      <button
        type="button"
        className={watchStyles.logButton}
        aria-label="Turn log"
        aria-expanded={logOpen}
        aria-controls="spectator-turn-log"
        onClick={onToggleLog}
      >
        Log
      </button>
    </header>
  );
}

function SpectatorBoard({
  room,
  connection,
  snapshot,
  backLink,
}: {
  readonly room: RoomView;
  readonly connection: ConnectionStatus;
  readonly snapshot: SpectatorSnapshot;
  readonly backLink?: WatchBackLink;
}) {
  const { view, defs, log, clocks, presence, seatNames, cosmetics, altArt } = snapshot;
  const plates = useSpectatorSeatPlates(clocks, seatNames);
  const observeField = useBoardCanvas();
  const [logOpen, setLogOpen] = useState(false);
  const table = buildTableView(view, defs, "p1", undefined, {
    opponentName: seatNames.p2,
    spectator: true,
    seatNames,
    cosmetics,
    cardArts: altArt,
  });
  const spotlight = deriveSpotlight({
    seat: null,
    view,
    legalIntents: [],
    battlefieldName: showdownBattlefieldName(view, defs),
    spectator: true,
    seatNames,
  });
  const disconnected =
    view.status.kind === "playing"
      ? (["p1", "p2"] as const).filter((seat) => !presence.seats[seat].connected)
      : [];
  return (
    <main
      className={`${matchStyles.table} ${watchStyles.watchTable}`}
      data-testid="online-watch"
      data-seq={view.seq}
      data-status={view.status.kind}
      tabIndex={-1}
    >
      <SpectatorHeader
        room={room}
        view={view}
        victoryScore={table.victoryScore}
        logOpen={logOpen}
        onToggleLog={() => setLogOpen((open) => !open)}
        spotlight={spotlight}
        names={seatNames}
      />
      <div className={matchStyles.noticeRail} data-testid="watch-notice-rail">
        <ConnectionBanner connection={connection} />
        <PresenceNotices disconnected={disconnected} names={seatNames} />
      </div>
      <div className={`${matchStyles.body} ${watchStyles.body}`}>
        <div
          ref={observeField}
          className={`${matchStyles.field} ${watchStyles.watchField}`}
          data-area="field"
          data-testid="spectator-table"
        >
          <div className={watchStyles.boardWrap}>
            <PlayerNamesProvider plates={plates}>
              <Table
                table={table}
                spectator
                activeSeat={spotlight === null ? undefined : spotlight.actor}
                taskYou={spotlight?.taskYou}
                taskOpponent={spotlight?.taskOpponent}
              />
            </PlayerNamesProvider>
          </div>
          <WatchResult
            view={view}
            log={log}
            victoryScore={table.victoryScore}
            names={seatNames}
            backLink={backLink}
          />
        </div>
        <aside className={matchStyles.panel} aria-label="Match panel" data-area="panel">
          {spotlight !== null ? (
            <FocusHero
              state={spotlight}
              className={matchStyles.panelSection}
              testId="spectator-focus-hero"
            />
          ) : null}
          <section
            className={`${matchStyles.logDrawer} ${watchStyles.logDrawer}`}
            id="spectator-turn-log"
            aria-label="Turn log"
            data-testid="log-section"
            data-open={logOpen ? "true" : undefined}
          >
            <div className={matchStyles.logHead}>
              <h2 className={matchStyles.panelTitle}>Turn log</h2>
              <button
                type="button"
                className={matchStyles.logClose}
                onClick={() => setLogOpen(false)}
              >
                Close log
              </button>
            </div>
            <TurnLog viewer="p1" bot={null} spectator seatNames={seatNames} />
          </section>
        </aside>
      </div>
    </main>
  );
}

/** The live spectator match: a read-only table fed by the spectator snapshot. */
export function SpectatorMatch({
  room,
  connection,
  backLink,
}: {
  readonly room: RoomView;
  readonly connection: ConnectionStatus;
  readonly backLink?: WatchBackLink;
}) {
  const snapshot = useSpectatorSnapshot();
  useUpdateHold(snapshot.view.status.kind === "finished" ? null : "live");
  return (
    <SpectatorBoard room={room} connection={connection} snapshot={snapshot} backLink={backLink} />
  );
}
