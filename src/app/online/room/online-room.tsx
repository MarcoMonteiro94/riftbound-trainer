"use client";

import { DEFAULT_SEAT_COSMETICS, type SeatCosmetics } from "@/lib/cosmetics";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Seat } from "@/lib/sim/engine";
import { useIsOnline } from "@/components/offline/OfflineProvider";
import { OnlineRoomSkeleton } from "@/components/states/Skeletons";
import { createRemoteMatchController, type RemoteMatchController } from "@/lib/sim/client";
import {
  PROTOCOL_VERSION,
  type DeckChoice,
  type MatchSnapshot,
  type PresenceView,
  type RoomView,
  type ServerMessage,
} from "@/lib/sim/online";
import {
  connectOnline,
  type ConnectionStatus,
  type OnlineConnection,
} from "@/lib/sim/online/connection";
import {
  ONLINE_ROOM_CODE,
  clearOnlineSession,
  hasSeenMatchFound,
  markMatchFoundSeen,
  normalizeOnlineName,
  onlineWsUrl,
  readMatchOrigin,
  readOnlineAuthToken,
  readOnlineName,
  readOnlineSession,
  writeOnlineSession,
  writeRequeueRequest,
} from "../online-session";
import {
  OnlineLobby,
  deckChoiceOf,
  deckOptionKey,
  defaultDeckOptionKey,
  syncSelectedDeckKey,
  type OnlineDeckError,
  type OnlineDeckOption,
} from "../online-lobby";
import { OnlineTable } from "../online-table";
import { MatchFoundModal } from "../match-found-modal";
import { lobbySlotsFor } from "../slots/online-room-slots";
import styles from "../online.module.css";

const OPPONENT_LEFT_ABORT_MS = 3_500;

/** Rejeições de `hello resume` em que o token guardado é inválido para a sessão atual (#1174). */
const STALE_SEAT_TOKEN_ERRORS: ReadonlySet<string> = new Set([
  "Seat belongs to another account",
  "Invalid seat token",
]);

export interface OnlineRoomProps {
  readonly code: string;
  readonly decks?: readonly OnlineDeckOption[];
  readonly seatCosmetics?: SeatCosmetics;
  /** Access token da sessão Supabase (lido no servidor) para o handshake WS. */
  readonly authToken?: string;
  /** Id da conta logada: escopa o nome escolhido no hub (#1243). */
  readonly accountId?: string;
  /** Nome real da conta logada (server-rendered), usado quando não há nome escolhido. */
  readonly accountName?: string;
  /** Contas beta (#1209): sem acesso, esconde resultado Ranked e histórico. */
  readonly betaAccess?: boolean;
}

export function OnlineRoom({
  code,
  decks = [],
  seatCosmetics = DEFAULT_SEAT_COSMETICS,
  authToken: serverAuthToken,
  accountId,
  accountName,
  betaAccess = true,
}: OnlineRoomProps) {
  const router = useRouter();
  const online = useIsOnline();
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [room, setRoom] = useState<RoomView | null>(null);
  const [seat, setSeat] = useState<Seat | null>(null);
  const [controller, setController] = useState<RemoteMatchController | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedDeck, setSelectedDeck] = useState<string | null>(null);
  const [deckError, setDeckError] = useState<OnlineDeckError | null>(null);
  const [presence, setPresence] = useState<PresenceView | null>(null);
  const [matchFoundOpen, setMatchFoundOpen] = useState(false);
  const [matchFoundRatings, setMatchFoundRatings] = useState<
    Partial<Record<Seat, number>> | undefined
  >(undefined);
  const tokenRef = useRef<string | null>(null);
  const seatRef = useRef<Seat | null>(null);
  const connectionRef = useRef<OnlineConnection | null>(null);
  const controllerRef = useRef<RemoteMatchController | null>(null);
  const disposedRef = useRef(false);
  const abortedRef = useRef(false);
  const validCode = ONLINE_ROOM_CODE.test(code);

  useEffect(() => {
    if (!validCode || !online) return;
    disposedRef.current = false;
    const saved = readOnlineSession(code);
    tokenRef.current = saved?.token ?? null;
    seatRef.current = saved?.seat ?? null;
    setSeat(seatRef.current);
    const preferredName = readOnlineName(accountId) ?? normalizeOnlineName(accountName);

    const openMatchFoundIfNeeded = () => {
      if (hasSeenMatchFound(code)) return;
      markMatchFoundSeen(code);
      const origin = readMatchOrigin(code);
      if (origin?.ratings !== undefined) setMatchFoundRatings(origin.ratings);
      setMatchFoundOpen(true);
    };

    const attachSnapshot = (snapshot: MatchSnapshot, activeSeat: Seat) => {
      const connection = connectionRef.current;
      if (connection === null) return;
      const next = createRemoteMatchController({
        connection,
        roomCode: code,
        seat: activeSeat,
        initial: snapshot,
      });
      controllerRef.current = next;
      setController(next);
    };

    const onMessage = (message: ServerMessage) => {
      switch (message.type) {
        case "welcome": {
          if (message.seat !== undefined) {
            const activeSeat = message.seat;
            seatRef.current = activeSeat;
            setSeat(activeSeat);
            setSelectedDeck((current) =>
              syncSelectedDeckKey(current, decks, activeSeat, message.room),
            );
            if (message.token !== undefined) {
              tokenRef.current = message.token;
              writeOnlineSession(code, message.token, activeSeat);
            }
          }
          setRoom(message.room);
          setError(null);
          if (message.snapshot !== undefined && seatRef.current !== null) {
            setPresence(message.snapshot.presence);
            attachSnapshot(message.snapshot, seatRef.current);
            if (message.room.status === "playing") openMatchFoundIfNeeded();
          } else {
            controllerRef.current = null;
            setController(null);
          }
          return;
        }
        case "room": {
          if (message.room.status === "closed") {
            disposedRef.current = true;
            setMatchFoundOpen(false);
            clearOnlineSession(code);
            connectionRef.current?.dispose();
            connectionRef.current = null;
            controllerRef.current = null;
            router.replace("/online?notice=room-closed");
            return;
          }
          setRoom(message.room);
          if (seatRef.current !== null) {
            const activeSeat = seatRef.current;
            setSelectedDeck((current) =>
              syncSelectedDeckKey(current, decks, activeSeat, message.room),
            );
          }
          setDeckError(null);
          return;
        }
        case "matchStart": {
          if (seatRef.current !== null) {
            setPresence(message.snapshot.presence);
            attachSnapshot(message.snapshot, seatRef.current);
            openMatchFoundIfNeeded();
          }
          return;
        }
        case "state":
        case "stateSync": {
          controllerRef.current?.applyServerMessage(message);
          return;
        }
        case "presence": {
          setPresence(message.presence);
          controllerRef.current?.applyServerMessage(message);
          return;
        }
        case "rejected":
        case "clocks":
        case "rematch":
        case "rankedResult": {
          controllerRef.current?.applyServerMessage(message);
          return;
        }
        case "error": {
          if (message.code === "invalid_deck") {
            setDeckError({ message: message.message, issues: message.issues ?? [] });
            setError(null);
          } else if (
            message.code === "unauthorized" &&
            tokenRef.current !== null &&
            STALE_SEAT_TOKEN_ERRORS.has(message.message)
          ) {
            // #1174: o token guardado é de outra conta/sessão. Descarta e tenta
            // entrar como novo assento conforme o estado da sala (sem loop).
            tokenRef.current = null;
            seatRef.current = null;
            setSeat(null);
            clearOnlineSession(code);
            setError(null);
            const fallbackAuthToken = readOnlineAuthToken(serverAuthToken);
            connectionRef.current?.send({
              type: "hello",
              v: PROTOCOL_VERSION,
              action: "join",
              roomCode: code,
              ...(preferredName === undefined ? {} : { name: preferredName }),
              ...(fallbackAuthToken === undefined ? {} : { authToken: fallbackAuthToken }),
            });
          } else {
            setError(message.message);
          }
          return;
        }
        case "queue":
        case "pong":
          return;
        default: {
          const unreachable: never = message;
          void unreachable;
        }
      }
    };

    const connection = connectOnline({
      url: onlineWsUrl(),
      hello: () => {
        const token = tokenRef.current;
        const authToken = readOnlineAuthToken(serverAuthToken);
        if (token !== null) {
          return {
            type: "hello",
            v: PROTOCOL_VERSION,
            action: "resume",
            roomCode: code,
            token,
            ...(authToken === undefined ? {} : { authToken }),
          };
        }
        return {
          type: "hello",
          v: PROTOCOL_VERSION,
          action: "join",
          roomCode: code,
          ...(preferredName === undefined ? {} : { name: preferredName }),
          ...(authToken === undefined ? {} : { authToken }),
        };
      },
      handlers: {
        onMessage,
        onStatus(next, info) {
          setStatus(next);
          if (next === "closed" && !disposedRef.current) {
            if (info?.code === 4001 || info?.reason === "replaced") {
              setError("This seat was opened in another tab.");
            }
          }
        },
      },
    });
    connectionRef.current = connection;
    return () => {
      disposedRef.current = true;
      connection.dispose();
      connectionRef.current = null;
      controllerRef.current = null;
    };
  }, [code, validCode, router, online, serverAuthToken, decks, accountId, accountName]);

  const opponentSeat: Seat = seat === "p1" ? "p2" : "p1";
  const opponentConnected =
    room?.seats[opponentSeat]?.connected !== false &&
    presence?.seats[opponentSeat]?.connected !== false;

  const enterMatchFound = useCallback(() => {
    markMatchFoundSeen(code);
    setMatchFoundOpen(false);
  }, [code]);

  const abortMatchFound = useCallback(() => {
    if (abortedRef.current) return;
    abortedRef.current = true;
    const origin = readMatchOrigin(code);
    if (origin !== null) {
      const deckKey = origin.deckKey ?? selectedDeck ?? undefined;
      const opponentName = room?.seats[seat === "p1" ? "p2" : "p1"]?.name?.trim();
      writeRequeueRequest({
        mode: origin.mode,
        ...(deckKey === undefined || deckKey === "" ? {} : { deckKey }),
        ...(opponentName ? { opponentName } : {}),
      });
    }
    disposedRef.current = true;
    setMatchFoundOpen(false);
    const connection = connectionRef.current;
    connection?.send({ type: "leave", v: PROTOCOL_VERSION });
    connection?.dispose();
    connectionRef.current = null;
    controllerRef.current = null;
    clearOnlineSession(code);
    const params = new URLSearchParams({ notice: "opponent-left" });
    if (origin !== null) params.set("mode", origin.mode);
    router.replace(`/online?${params.toString()}`);
  }, [code, router, selectedDeck, room, seat]);

  useEffect(() => {
    if (!matchFoundOpen || room === null || seat === null) return;
    if (opponentConnected) return;
    const timer = window.setTimeout(abortMatchFound, OPPONENT_LEFT_ABORT_MS);
    return () => window.clearTimeout(timer);
  }, [matchFoundOpen, room, seat, opponentConnected, abortMatchFound]);

  const sendReady = (ready: boolean) => {
    if (ready && deckError !== null) return;
    const sent = connectionRef.current?.send({ type: "ready", v: PROTOCOL_VERSION, ready });
    if (!sent) setError("Not connected to the game server.");
    else setError(null);
  };

  const sendDeck = (choice: DeckChoice, key: string) => {
    setSelectedDeck(key);
    setDeckError(null);
    const sent = connectionRef.current?.send({ type: "deck", v: PROTOCOL_VERSION, deck: choice });
    if (!sent) setError("Not connected to the game server.");
    else setError(null);
  };

  const selectDeck = (option: OnlineDeckOption) => {
    sendDeck(deckChoiceOf(option, seatCosmetics), deckOptionKey(option));
  };

  const leaveRoom = () => {
    disposedRef.current = true;
    setMatchFoundOpen(false);
    const connection = connectionRef.current;
    connection?.send({ type: "leave", v: PROTOCOL_VERSION });
    connection?.dispose();
    connectionRef.current = null;
    controllerRef.current = null;
    clearOnlineSession(code);
    router.push("/online");
  };

  if (!online && room === null && error === null) {
    return (
      <main className={styles.message} data-testid="online-room-offline">
        <h1 className={styles.heading}>You&apos;re offline</h1>
        <p className={styles.status} role="status">
          Online rooms need a connection. Practice vs the bot still works offline from Play.
        </p>
        <Link href="/online" className={styles.backLink}>
          Back to online
        </Link>
      </main>
    );
  }

  if (!validCode) {
    return (
      <main className={styles.message}>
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

  const shownStatus: ConnectionStatus = online ? status : "closed";

  if (room !== null && seat !== null && controller !== null) {
    return (
      <>
        <OnlineTable
          controller={controller}
          seat={seat}
          room={room}
          connection={shownStatus}
          error={error}
          betaAccess={betaAccess}
          onLeaveRoom={leaveRoom}
        />
        {matchFoundOpen ? (
          <MatchFoundModal
            room={room}
            seat={seat}
            opponentConnected={opponentConnected}
            {...(matchFoundRatings === undefined ? {} : { rankedRatings: matchFoundRatings })}
            onEnter={enterMatchFound}
          />
        ) : null}
      </>
    );
  }

  if (room !== null && seat !== null) {
    return (
      <OnlineLobby
        room={room}
        seat={seat}
        connection={shownStatus}
        decks={decks}
        selectedDeck={selectedDeck ?? defaultDeckOptionKey(seat)}
        deckError={deckError}
        error={error}
        slots={lobbySlotsFor({ room, seat, connection: shownStatus })}
        onSelectDeck={selectDeck}
        onReady={sendReady}
        onLeaveRoom={leaveRoom}
      />
    );
  }

  if (error !== null) {
    return (
      <main className={styles.message} data-testid="online-room-error">
        <h1 className={styles.heading}>Could not join the room</h1>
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
    <OnlineRoomSkeleton
      code={code}
      connectionLabel={status === "reconnecting" ? "Reconnecting…" : "Connecting…"}
    />
  );
}
