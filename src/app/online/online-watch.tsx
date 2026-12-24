"use client";

/**
 * Página de espectador `/online/watch/[code]` (F7 I9c, #929): conecta com
 * `hello action:"spectate"` (sem token/assento), mostra "Match not started yet"
 * no lobby e, com a partida em andamento, renderiza a mesa real somente-leitura
 * (`SpectatorMatch`: `Table` + `TurnLog`, nomes neutros "Player 1"/"Player 2",
 * sem mão própria e sem controles de ação).
 */

import { useUpdateHold } from "@/components/offline/use-update-hold";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { PROTOCOL_VERSION } from "@/lib/sim/online";
import { useIsOnline } from "@/components/offline/OfflineProvider";
import { OnlineWatchSkeleton } from "@/components/states/Skeletons";
import type { RoomView } from "@/lib/sim/online";
import {
  connectOnline,
  type ConnectionStatus,
  type OnlineConnection,
} from "@/lib/sim/online/connection";
import {
  createSpectatorMatchController,
  type SpectatorMatchController,
} from "@/lib/sim/client/online/spectator-controller";
import { MatchProvider } from "@/lib/sim/client/react";
import { ONLINE_ROOM_CODE, onlineWsUrl, readOnlineAuthToken } from "./online-session";
import { ConnectionBanner, SpectatorMatch, type WatchBackLink } from "./spectator-table";
import styles from "./online.module.css";
import watchStyles from "./online-watch.module.css";

function closedRoomMessage(code: string): string {
  return `Room ${code} is closed`;
}

export interface OnlineWatchViewProps {
  readonly code: string;
  readonly room: RoomView | null;
  readonly controller: SpectatorMatchController | null;
  readonly connection: ConnectionStatus;
  readonly error?: string | null;
  readonly backLink?: WatchBackLink;
}

/** Apresentação da página de espectador (separada da conexão para testes). */
export function OnlineWatchView({
  code,
  room,
  controller,
  connection,
  error = null,
  backLink,
}: OnlineWatchViewProps) {
  const failure =
    error ?? (room !== null && room.status === "closed" ? closedRoomMessage(room.code) : null);
  useUpdateHold(room !== null && controller !== null ? null : "live");
  if (failure !== null) {
    return (
      <main className={styles.message} data-testid="online-watch-error">
        <h1 className={styles.heading}>Could not watch the room</h1>
        <p className={styles.error} role="alert">
          {failure}
        </p>
        <Link href={backLink?.href ?? "/online"} className={styles.backLink}>
          {backLink?.label ?? "Back to online"}
        </Link>
      </main>
    );
  }
  if (room === null) {
    return (
      <OnlineWatchSkeleton
        code={code}
        connectionLabel={connection === "reconnecting" ? "Reconnecting…" : "Connecting…"}
      />
    );
  }
  if (controller !== null) {
    return (
      <MatchProvider controller={controller}>
        <SpectatorMatch room={room} connection={connection} backLink={backLink} />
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
  /** Access token da sessão Supabase (lido no servidor) para o handshake WS. */
  readonly authToken?: string;
  /** Só o admin (#1362): volta para a lista ao vivo. */
  readonly backLink?: WatchBackLink;
}

/** Rota de espectador: abre `hello action:"spectate"` e acompanha a sala. */
export function OnlineWatch({ code, authToken: serverAuthToken, backLink }: OnlineWatchProps) {
  const validCode = ONLINE_ROOM_CODE.test(code);
  const online = useIsOnline();
  const [room, setRoom] = useState<RoomView | null>(null);
  const [controller, setController] = useState<SpectatorMatchController | null>(null);
  const [connection, setConnection] = useState<ConnectionStatus>("connecting");
  const [error, setError] = useState<string | null>(null);
  const connectionRef = useRef<OnlineConnection | null>(null);
  const controllerRef = useRef<SpectatorMatchController | null>(null);
  const disposedRef = useRef(false);

  useEffect(() => {
    if (!validCode || !online) return;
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
    const authToken = readOnlineAuthToken(serverAuthToken);
    const conn = connectOnline({
      url: onlineWsUrl(),
      hello: () => ({
        type: "hello",
        v: PROTOCOL_VERSION,
        action: "spectate",
        roomCode: code,
        ...(authToken === undefined ? {} : { authToken }),
      }),
      handlers: {
        onMessage(message) {
          const stopWatching = (reason: string) => {
            setRoom(null);
            controllerRef.current = null;
            setController(null);
            setError(reason);
          };
          switch (message.type) {
            case "welcome": {
              if (message.room.status === "closed") {
                stopWatching(closedRoomMessage(message.room.code));
                return;
              }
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
            case "stateSync":
            case "presence":
            case "clocks":
            case "rematch": {
              controllerRef.current?.applyServerMessage(message);
              return;
            }
            case "room": {
              if (message.room.status === "closed") {
                stopWatching(closedRoomMessage(message.room.code));
                return;
              }
              setRoom(message.room);
              return;
            }
            case "error": {
              stopWatching(message.message);
              return;
            }
            // Only sent to sockets that asked for series messages (#1487).
            case "series":
            case "rejected":
            case "queue":
            case "rankedResult":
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
  }, [code, validCode, online, serverAuthToken]);

  if (!online && room === null) {
    return (
      <main className={styles.message} data-testid="online-watch-offline">
        <h1 className={styles.heading}>You&apos;re offline</h1>
        <p className={styles.status} role="status">
          Watching a room needs a connection. Practice vs the bot still works offline from Play.
        </p>
        <Link href="/online" className={styles.backLink}>
          Back to online
        </Link>
      </main>
    );
  }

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
      connection={online ? connection : "closed"}
      error={error}
      backLink={backLink}
    />
  );
}
