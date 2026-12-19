"use client";

/**
 * Página de espectador `/online/watch/[code]` (F7 I9c): conecta com
 * `hello action:"spectate"` (sem token/assento), mostra "Match not started yet"
 * no lobby e, com a partida em andamento, reutiliza a mesa (cartas, runas,
 * battlefields) e o `TurnLog` em modo somente-leitura. Sem mão própria, sem
 * controles de ação, Concede/Setup/Undo/Rematch; nomes neutros "Player 1" /
 * "Player 2" e resultado final visível.
 */

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { GamePhase, GameState, Seat } from "@/lib/sim/engine";
import { PROTOCOL_VERSION } from "@/lib/sim/online";
import type { RoomView } from "@/lib/sim/online";
import {
  connectOnline,
  type ConnectionStatus,
  type OnlineConnection,
} from "@/lib/sim/online/connection";
import { buildTableView, type PlayerView } from "@/lib/sim/client";
import { playerTurnNumber } from "@/lib/sim/client/turn-number";
import {
  createSpectatorMatchController,
  type SpectatorMatchController,
} from "@/lib/sim/client/online/spectator-controller";
import { MatchProvider } from "@/lib/sim/client/react";
import { useSpectatorSnapshot } from "@/lib/sim/client/react/online-spectate";
import { Card, CardList, RuneArea } from "@/components/table";
import { Pile } from "@/components/table/Pile";
import { TurnLog } from "@/app/practice/turn-log";
import { endReason } from "@/app/practice/match-lifecycle";
import { ONLINE_ROOM_CODE, onlineWsUrl } from "./online-session";
import styles from "./online.module.css";
import watchStyles from "./online-watch.module.css";

const PHASES: Readonly<Record<GamePhase, string>> = {
  awaken: "Awaken",
  beginning: "Beginning",
  channel: "Channel",
  draw: "Draw",
  main: "Main",
  ending: "Ending",
};

const seatLabel = (seat: Seat): string => (seat === "p1" ? "Player 1" : "Player 2");
const otherSeat = (seat: Seat): Seat => (seat === "p1" ? "p2" : "p1");

function turnStatus(view: GameState): string {
  if (view.status.kind === "finished") return "Game over";
  const phase = view.turn.phase;
  if (phase === "battlefield") return "Choose battlefield";
  if (phase === "turnOrder") return "Turn order";
  if (phase === "mulligan") return "Mulligan";
  if (phase === "ready") return "Ready to start";
  return `Turn ${playerTurnNumber(view.turn)} · ${seatLabel(view.turn.turnPlayer)} · ${PHASES[phase]} phase`;
}

/** Neutraliza os rótulos "You"/"Opponent" herdados do `buildTableView`. */
function neutralize(text: string): string {
  return text
    .replace(/\bthe opponent\b/g, "Player 2")
    .replace(/\bOpponent\b/g, "Player 2")
    .replace(/\bYou\b/g, "Player 1")
    .replace(/\byou\b/g, "Player 1");
}

function ConnectionBanner({ connection }: { readonly connection: ConnectionStatus }) {
  if (connection === "connected") return null;
  const text =
    connection === "reconnecting"
      ? "Reconnecting…"
      : connection === "connecting"
        ? "Connecting…"
        : "Offline";
  return (
    <p
      className={styles.banner}
      role="status"
      data-testid="watch-connection-banner"
      data-connection={connection}
    >
      {text}
    </p>
  );
}

function PresenceNotices({ disconnected }: { readonly disconnected: readonly Seat[] }) {
  if (disconnected.length === 0) return null;
  return (
    <>
      {disconnected.map((seat) => (
        <p
          key={seat}
          className={styles.banner}
          role="status"
          data-testid={`watch-presence-${seat}`}
          data-state="disconnected"
        >
          {seatLabel(seat)} disconnected. Waiting for them to reconnect…
        </p>
      ))}
    </>
  );
}

function SpectatorPlayer({
  label,
  player,
}: {
  readonly label: string;
  readonly player: PlayerView;
}) {
  const flipped = player.seat === "p2";
  return (
    <section
      className={watchStyles.player}
      aria-label={`${label} board`}
      data-testid={`spectator-player-${player.seat}`}
      data-seat={player.seat}
    >
      <header className={watchStyles.playerHead}>
        <h2 className={watchStyles.playerName}>{label}</h2>
        <span className={watchStyles.points}>{player.points} points</span>
      </header>
      <div className={watchStyles.playerBody}>
        <RuneArea player={{ ...player, title: label, isViewer: player.seat === "p1" }} />
        <div className={watchStyles.zones}>
          <section className={watchStyles.zone} aria-label={`${label} Base`}>
            <h3 className={watchStyles.zoneLabel}>Base</h3>
            {player.base.length > 0 ? (
              <CardList
                cards={player.base}
                fan
                stack="group"
                label={`${label} Base cards`}
                playable={false}
              />
            ) : (
              <p className={watchStyles.empty}>No cards</p>
            )}
          </section>
          <section className={watchStyles.zone} aria-label={`${label} Legend and Champion Zone`}>
            <h3 className={watchStyles.zoneLabel}>Legend</h3>
            {player.legend !== null ? (
              <Card card={player.legend} />
            ) : (
              <p className={watchStyles.empty}>None</p>
            )}
            <h3 className={watchStyles.zoneLabel}>Champion Zone</h3>
            {player.champion.length > 0 ? (
              <CardList
                cards={player.champion}
                label={`${label} Champion Zone cards`}
                playable={false}
              />
            ) : (
              <p className={watchStyles.empty}>Empty</p>
            )}
          </section>
          <div className={watchStyles.piles} aria-label={`${label} Piles`}>
            <Pile
              kind="main-deck"
              owner={label}
              zone="Main Deck"
              count={player.mainDeckCount}
              flipped={flipped}
            />
            <Pile
              kind="trash"
              owner={label}
              zone="Trash"
              count={player.trash.length}
              flipped={flipped}
            />
            {player.banishmentCount > 0 ? (
              <Pile
                kind="banishment"
                owner={label}
                zone="Banishment"
                count={player.banishmentCount}
                flipped={flipped}
              />
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}

function SpectatorBattlefield({
  battlefield,
}: {
  readonly battlefield: ReturnType<typeof buildTableView>["battlefields"][number];
}) {
  const name = battlefield.name;
  const statusText =
    battlefield.contestedBy !== null
      ? "Contested"
      : battlefield.controller !== null
        ? `Controlled by ${seatLabel(battlefield.controller)}`
        : "Uncontrolled";
  const empty =
    battlefield.yourUnits.length === 0 &&
    battlefield.opponentUnits.length === 0 &&
    battlefield.gear.length === 0;
  return (
    <section
      className={watchStyles.battlefield}
      aria-label={`Battlefield ${name}`}
      data-testid="spectator-battlefield"
      data-card-id={battlefield.id}
      data-status={battlefield.status}
    >
      <header className={watchStyles.battlefieldHead}>
        <h2 className={watchStyles.battlefieldName}>{name}</h2>
        <span className={watchStyles.chip}>{statusText}</span>
        {battlefield.showdown !== null ? (
          <span className={watchStyles.chip}>{battlefield.showdown}</span>
        ) : null}
      </header>
      {battlefield.showdownDetail !== null ? (
        <p className={watchStyles.showdown} data-testid="watch-showdown-detail">
          {neutralize(battlefield.showdownDetail)}
        </p>
      ) : null}
      <div className={watchStyles.battlefieldSides}>
        <div className={watchStyles.battlefieldSide} data-side="p2">
          <span className={watchStyles.sideLabel}>
            Player 2
            {battlefield.opponentMight !== null ? ` · Might ${battlefield.opponentMight}` : ""}
          </span>
          {battlefield.opponentUnits.length > 0 ? (
            <CardList
              cards={battlefield.opponentUnits}
              fan
              stack
              label={`Player 2 units at ${name}`}
              playable={false}
            />
          ) : null}
        </div>
        <div className={watchStyles.battlefieldSide} data-side="p1">
          <span className={watchStyles.sideLabel}>
            Player 1{battlefield.yourMight !== null ? ` · Might ${battlefield.yourMight}` : ""}
          </span>
          {battlefield.yourUnits.length > 0 ? (
            <CardList
              cards={battlefield.yourUnits}
              fan
              stack
              label={`Player 1 units at ${name}`}
              playable={false}
            />
          ) : null}
        </div>
      </div>
      {battlefield.gear.length > 0 ? (
        <div className={watchStyles.gear}>
          <span className={watchStyles.sideLabel}>Gear</span>
          <CardList cards={battlefield.gear} label={`Gear at ${name}`} playable={false} />
        </div>
      ) : null}
      {battlefield.facedown !== null ? (
        <div className={watchStyles.facedown}>
          <span className={watchStyles.sideLabel}>Facedown</span>
          <Card card={battlefield.facedown} />
        </div>
      ) : null}
      {empty ? <p className={watchStyles.empty}>No units</p> : null}
    </section>
  );
}

function WatchResult({
  view,
  log,
  victoryScore,
}: {
  readonly view: GameState;
  readonly log: ReturnType<SpectatorMatchController["getLog"]>;
  readonly victoryScore: number;
}) {
  if (view.status.kind !== "finished") return null;
  const winner = view.status.winner;
  const loser = otherSeat(winner);
  const reason =
    view.status.reason === "concede" ? `${seatLabel(loser)} conceded.` : `${endReason(view, log)}.`;
  return (
    <section
      className={watchStyles.result}
      data-testid="watch-result"
      data-outcome={winner}
      aria-labelledby="watch-result-title"
    >
      <p className={styles.kicker}>Match complete</p>
      <h2 id="watch-result-title" className={watchStyles.resultTitle}>
        {seatLabel(winner)} wins
      </h2>
      <p className={watchStyles.resultReason}>{reason}</p>
      <p className={watchStyles.resultScore}>
        Final score: {seatLabel("p1")} {view.players.p1.points} – {view.players.p2.points}{" "}
        {seatLabel("p2")} · First to {victoryScore}
      </p>
    </section>
  );
}

function SpectatorMatch({
  room,
  connection,
}: {
  readonly room: RoomView;
  readonly connection: ConnectionStatus;
}) {
  const { view, defs, log, presence } = useSpectatorSnapshot();
  const table = buildTableView(view, defs, "p1", undefined, { opponentName: "Player 2" });
  const disconnected =
    view.status.kind === "playing"
      ? (["p1", "p2"] as const).filter((seat) => !presence.seats[seat].connected)
      : [];
  return (
    <main
      className={watchStyles.watch}
      data-testid="online-watch"
      data-seq={view.seq}
      data-status={view.status.kind}
    >
      <header className={watchStyles.head}>
        <Link href="/online" className={styles.backLink}>
          Back to online
        </Link>
        <p className={styles.kicker}>Spectator</p>
        <h1 className={watchStyles.heading}>Watch room</h1>
        <div className={watchStyles.metaRow}>
          <span className={watchStyles.code} data-testid="watch-room-code">
            {room.code}
          </span>
          <span className={watchStyles.status} data-testid="watch-status">
            {turnStatus(view)}
          </span>
          <span className={watchStyles.score} data-testid="watch-score">
            <b>{seatLabel("p1")}</b> {table.you.points} – {table.opponent.points}{" "}
            <b>{seatLabel("p2")}</b>
            <span className={watchStyles.scoreNote}> · First to {table.victoryScore}</span>
          </span>
        </div>
      </header>
      <ConnectionBanner connection={connection} />
      <PresenceNotices disconnected={disconnected} />
      <WatchResult view={view} log={log} victoryScore={table.victoryScore} />
      <div className={watchStyles.board} data-testid="spectator-table">
        <SpectatorPlayer label={seatLabel("p2")} player={table.opponent} />
        <section
          className={watchStyles.battlefields}
          aria-label="Battlefields"
          data-area="battlefields"
        >
          {table.battlefields.map((battlefield) => (
            <SpectatorBattlefield key={battlefield.id} battlefield={battlefield} />
          ))}
        </section>
        <SpectatorPlayer label={seatLabel("p1")} player={table.you} />
      </div>
      <aside className={watchStyles.panel} aria-label="Match panel">
        <section className={watchStyles.logSection} aria-label="Turn log">
          <h2 className={watchStyles.panelTitle}>Turn log</h2>
          <TurnLog viewer="p1" bot={null} spectator />
        </section>
      </aside>
    </main>
  );
}

export interface OnlineWatchViewProps {
  readonly code: string;
  readonly room: RoomView | null;
  readonly controller: SpectatorMatchController | null;
  readonly connection: ConnectionStatus;
  readonly error?: string | null;
}

/** Apresentação da página de espectador (separada da conexão para testes). */
export function OnlineWatchView({
  code,
  room,
  controller,
  connection,
  error = null,
}: OnlineWatchViewProps) {
  if (room === null) {
    if (error !== null) {
      return (
        <main className={styles.message} data-testid="online-watch-error">
          <h1 className={styles.heading}>Could not watch the room</h1>
          <p className={styles.error} role="alert">
            {error}
          </p>
          <Link href="/online" className={styles.backLink}>
            Back to online
          </Link>
        </main>
      );
    }
    return (
      <main className={styles.message} data-testid="online-watch-loading">
        <h1 className={styles.heading}>Joining room {code}…</h1>
        <p className={styles.status} role="status">
          {connection === "reconnecting" ? "Reconnecting…" : "Connecting…"}
        </p>
      </main>
    );
  }
  if (controller !== null) {
    return (
      <MatchProvider controller={controller}>
        <SpectatorMatch room={room} connection={connection} />
      </MatchProvider>
    );
  }
  return (
    <main className={watchStyles.watch} data-testid="online-watch" data-room-status={room.status}>
      <header className={watchStyles.head}>
        <Link href="/online" className={styles.backLink}>
          Back to online
        </Link>
        <p className={styles.kicker}>Spectator</p>
        <h1 className={watchStyles.heading}>Watch room</h1>
        <span className={watchStyles.code} data-testid="watch-room-code">
          {room.code}
        </span>
      </header>
      <ConnectionBanner connection={connection} />
      <section
        className={watchStyles.lobbyCard}
        aria-labelledby="watch-lobby-title"
        data-testid="online-watch-lobby"
      >
        <h2 id="watch-lobby-title" className={watchStyles.lobbyTitle}>
          Lobby
        </h2>
        <p className={watchStyles.lobbyStatus} data-testid="watch-lobby-status">
          Match not started yet
        </p>
        <p className={styles.cardText}>
          The board appears here as soon as both players start the match.
        </p>
      </section>
    </main>
  );
}

export interface OnlineWatchProps {
  readonly code: string;
}

/** Rota de espectador: abre `hello action:"spectate"` e acompanha a sala. */
export function OnlineWatch({ code }: OnlineWatchProps) {
  const validCode = ONLINE_ROOM_CODE.test(code);
  const [room, setRoom] = useState<RoomView | null>(null);
  const [controller, setController] = useState<SpectatorMatchController | null>(null);
  const [connection, setConnection] = useState<ConnectionStatus>("connecting");
  const [error, setError] = useState<string | null>(null);
  const connectionRef = useRef<OnlineConnection | null>(null);
  const controllerRef = useRef<SpectatorMatchController | null>(null);
  const disposedRef = useRef(false);

  useEffect(() => {
    if (!validCode) return;
    disposedRef.current = false;
    const ensureController = (
      snapshot: Parameters<typeof createSpectatorMatchController>[0]["initial"],
    ) => {
      const existing = controllerRef.current;
      if (existing !== null) return existing;
      const active = connectionRef.current;
      if (active === null) return null;
      const next = createSpectatorMatchController({ connection: active, initial: snapshot });
      controllerRef.current = next;
      setController(next);
      return next;
    };
    const conn = connectOnline({
      url: onlineWsUrl(),
      hello: () => ({
        type: "hello",
        v: PROTOCOL_VERSION,
        action: "spectate",
        roomCode: code,
      }),
      handlers: {
        onMessage(message) {
          switch (message.type) {
            case "welcome": {
              setRoom(message.room);
              setError(null);
              if (message.snapshot !== undefined) {
                const existing = controllerRef.current;
                if (existing !== null) existing.applyServerMessage(message);
                else ensureController(message.snapshot);
              }
              return;
            }
            case "matchStart": {
              const existing = controllerRef.current;
              if (existing !== null) existing.applyServerMessage(message);
              else ensureController(message.snapshot);
              return;
            }
            case "state":
            case "presence":
            case "rematch": {
              controllerRef.current?.applyServerMessage(message);
              return;
            }
            case "room": {
              setRoom(message.room);
              return;
            }
            case "error": {
              setError(message.message);
              return;
            }
            case "rejected":
            case "queue":
            case "pong": {
              return;
            }
            default: {
              const unreachable: never = message;
              void unreachable;
            }
          }
        },
        onStatus(next) {
          if (!disposedRef.current) setConnection(next);
        },
      },
    });
    connectionRef.current = conn;
    return () => {
      disposedRef.current = true;
      conn.dispose();
      connectionRef.current = null;
      controllerRef.current = null;
    };
  }, [code, validCode]);

  if (!validCode) {
    return (
      <main className={styles.message} data-testid="online-watch-invalid">
        <h1 className={styles.heading}>Room not found</h1>
        <p className={styles.error} role="alert">
          That room code is not valid.
        </p>
        <Link href="/online" className={styles.backLink}>
          Back to online
        </Link>
      </main>
    );
  }

  return (
    <OnlineWatchView
      code={code}
      room={room}
      controller={controller}
      connection={connection}
      error={error}
    />
  );
}
