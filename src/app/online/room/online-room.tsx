"use client";

import { useUpdateHold } from "@/components/offline/use-update-hold";
import { DEFAULT_SEAT_COSMETICS, type SeatCosmetics } from "@/lib/cosmetics";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { LegendLook } from "@/lib/sim/cards/legend-art";
import type { Seat } from "@/lib/sim/engine";
import { useIsOnline } from "@/components/offline/OfflineProvider";
import { readEquippedDeck, writeEquippedDeck } from "@/app/play/equipped-deck";
import { playDeckName, onlineDeckKey } from "@/app/play/play-model";
import type { PlayDeckView } from "@/app/play/play-decks";
import {
  createAutoResolveMemory,
  createRemoteMatchController,
  type RemoteMatchController,
} from "@/lib/sim/client";
import {
  PROTOCOL_VERSION,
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
  clearPendingMatch,
  markMatchFoundSeen,
  onlineSeatName,
  onlineWsUrl,
  readMatchOrigin,
  readOnlineAuthToken,
  readOnlineSession,
  writeOnlineSession,
  writeRequeueRequest,
} from "../online-session";
import {
  deckChoiceOf,
  deckOptionKey,
  defaultDeckOptionKey,
  onlineDeckOptions,
  syncSelectedDeckKey,
} from "../online-decks";
import { sendFarewell } from "../farewell";
import { OnlineTable } from "../online-table";
import { MatchFoundModal } from "../match-found-modal";
import { RoomTable, type OnlineDeckError } from "./room-table";
import styles from "../online.module.css";

const OPPONENT_LEFT_ABORT_MS = 3_500;

/** Rejeições de `hello resume` em que o token guardado é inválido para a sessão atual (#1174). */
const STALE_SEAT_TOKEN_ERRORS: ReadonlySet<string> = new Set([
  "Seat belongs to another account",
  "Invalid seat token",
]);

export interface OnlineRoomProps {
  readonly code: string;
  readonly decks?: readonly PlayDeckView[];
  readonly savedDecksUnavailable?: boolean;
  /** Nome da Legend → arte e Domain, para o deck do amigo. */
  readonly legends?: Readonly<Record<string, LegendLook>>;
  readonly seatCosmetics?: SeatCosmetics;
  /** Access token da sessão Supabase (lido no servidor) para o handshake WS. */
  readonly authToken?: string;
  /** Nome real da conta logada (server-rendered): é o nome do assento (#1303). */
  readonly accountName?: string;
  /** Contas beta (#1209): sem acesso, esconde resultado Ranked e histórico. */
  readonly betaAccess?: boolean;
}

const NO_DECKS: readonly PlayDeckView[] = [];
const subscribeNothing = () => () => {};

/** O seu deck do `/play`, quando o servidor o aceita e ele é legal. */
function equippedDeckKey(decks: readonly PlayDeckView[]): string | null {
  const id = readEquippedDeck(decks.map((deck) => deck.id));
  const deck = decks.find((candidate) => candidate.id === id);
  return deck === undefined || !deck.isLegal ? null : onlineDeckKey(deck);
}

export function OnlineRoom({
  code,
  decks: serverDecks = NO_DECKS,
  savedDecksUnavailable = false,
  legends = {},
  seatCosmetics = DEFAULT_SEAT_COSMETICS,
  authToken: serverAuthToken,
  accountName,
  betaAccess = true,
}: OnlineRoomProps) {
  const router = useRouter();
  const online = useIsOnline();
  const decks = useMemo(
    () => serverDecks.map((deck) => ({ ...deck, name: playDeckName(deck) })),
    [serverDecks],
  );
  const options = useMemo(() => onlineDeckOptions(serverDecks), [serverDecks]);
  const equippedKey = useSyncExternalStore(
    subscribeNothing,
    () => equippedDeckKey(serverDecks),
    () => null,
  );
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [room, setRoom] = useState<RoomView | null>(null);
  const [seat, setSeat] = useState<Seat | null>(null);
  const [controller, setController] = useState<RemoteMatchController | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedDeck, setSelectedDeck] = useState<string | null>(null);
  const [deckError, setDeckError] = useState<OnlineDeckError | null>(null);
  const [presence, setPresence] = useState<PresenceView | null>(null);
  const [replaced, setReplaced] = useState(false);
  // Quem perdeu o assento só volta por "Use it here", nem quando a rede volta.
  const replacedRef = useRef(false);
  // "Use it here": uma conexão nova retoma o assento da outra aba.
  const [takeover, setTakeover] = useState(0);
  const [unready, setUnready] = useState(false);
  const unreadyRef = useRef(false);
  const [matchFoundOpen, setMatchFoundOpen] = useState(false);
  const [matchFoundRatings, setMatchFoundRatings] = useState<
    Partial<Record<Seat, number>> | undefined
  >(undefined);
  const tokenRef = useRef<string | null>(null);
  const seatRef = useRef<Seat | null>(null);
  const connectionRef = useRef<OnlineConnection | null>(null);
  const controllerRef = useRef<RemoteMatchController | null>(null);
  // #1439: sobrevive ao controller, que é recriado a cada `welcome`.
  const autoResolveMemoryRef = useRef(createAutoResolveMemory());
  const disposedRef = useRef(false);
  const abortedRef = useRef(false);
  const validCode = ONLINE_ROOM_CODE.test(code);

  useEffect(() => {
    if (!validCode) {
      router.replace("/online?notice=no-room");
      return;
    }
    if (!online || replacedRef.current) return;
    disposedRef.current = false;
    const saved = readOnlineSession(code);
    tokenRef.current = saved?.token ?? null;
    seatRef.current = saved?.seat ?? null;
    setSeat(seatRef.current);
    const preferredName = onlineSeatName(accountName);
    let deckSent = false;
    let gotRoom = false;

    /** Quem entra leva o deck da mesa: o servidor só tem o padrão do assento. */
    const bringDeck = (view: RoomView, mySeat: Seat) => {
      if (deckSent || view.status !== "lobby" || view.seats[mySeat]?.deck !== undefined) return;
      const key = equippedDeckKey(serverDecks);
      const option = options.find((candidate) => deckOptionKey(candidate) === key);
      if (option === undefined) return;
      deckSent = true;
      connectionRef.current?.send({
        type: "deck",
        v: PROTOCOL_VERSION,
        deck: deckChoiceOf(option, seatCosmetics),
      });
    };

    /** "Cancel ready" feito com o socket caído vale quando ele volta. */
    const settleUnready = (view: RoomView, mySeat: Seat, resend: boolean) => {
      if (!unreadyRef.current) return;
      if (view.seats[mySeat]?.ready !== true) {
        unreadyRef.current = false;
        setUnready(false);
      } else if (resend) {
        connectionRef.current?.send({ type: "ready", v: PROTOCOL_VERSION, ready: false });
      }
    };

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
        autoResolveMemory: autoResolveMemoryRef.current,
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
            if (message.room.seats[activeSeat]?.deck !== undefined) {
              setSelectedDeck((current) =>
                syncSelectedDeckKey(current, options, activeSeat, message.room),
              );
            }
            if (message.token !== undefined) {
              tokenRef.current = message.token;
              writeOnlineSession(code, message.token, activeSeat);
            }
            bringDeck(message.room, activeSeat);
            settleUnready(message.room, activeSeat, true);
          }
          gotRoom = true;
          replacedRef.current = false;
          setReplaced(false);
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
            if (message.room.seats[activeSeat]?.deck !== undefined) {
              setSelectedDeck((current) =>
                syncSelectedDeckKey(current, options, activeSeat, message.room),
              );
            }
            settleUnready(message.room, activeSeat, false);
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
          // A recusa de um pedido da série é dela, não do banner de deck (#1488).
          // Só a que o servidor marca: um erro alheio segue o caminho de sempre.
          const current = controllerRef.current;
          if (message.about === "series" && current?.getSeries()?.pending) {
            current.applyServerMessage(message);
            return;
          }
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
          } else if (
            !gotRoom &&
            (message.code === "room_not_found" || message.code === "room_full")
          ) {
            // Código errado e sala cheia voltam para o campo da mesa.
            disposedRef.current = true;
            clearOnlineSession(code);
            connectionRef.current?.dispose();
            connectionRef.current = null;
            const notice = message.code === "room_full" ? "room-full" : "no-room";
            router.replace(`/online?notice=${notice}&code=${code}`);
          } else {
            setError(message.message);
          }
          return;
        }
        // Only sent to sockets that asked for series messages (#1487).
        case "series": {
          controllerRef.current?.applyServerMessage(message);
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
          if (next !== "connected") controllerRef.current?.connectionLost();
          if (next === "closed" && !disposedRef.current) {
            if (info?.code === 4001 || info?.reason === "replaced") {
              replacedRef.current = true;
              setReplaced(true);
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
  }, [
    code,
    validCode,
    router,
    online,
    serverAuthToken,
    serverDecks,
    options,
    seatCosmetics,
    accountName,
    takeover,
  ]);

  const opponentSeat: Seat = seat === "p1" ? "p2" : "p1";
  const opponentConnected =
    room?.seats[opponentSeat]?.connected !== false &&
    presence?.seats[opponentSeat]?.connected !== false;

  // #1459: na sala (e até a mesa assumir) nada de aviso nem recarga.
  useUpdateHold(room !== null && seat !== null && controller !== null ? null : "live");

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
        ...(origin.bestOf === undefined ? {} : { bestOf: origin.bestOf }),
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
    unreadyRef.current = !ready;
    setUnready(!ready);
    const sent = connectionRef.current?.send({ type: "ready", v: PROTOCOL_VERSION, ready });
    if (!sent && ready) setError("Not connected to the game server.");
    else setError(null);
  };

  const selectDeck = (deck: PlayDeckView) => {
    const key = onlineDeckKey(deck);
    const option = options.find((candidate) => deckOptionKey(candidate) === key);
    if (key === null || option === undefined) return;
    writeEquippedDeck(deck.id);
    setSelectedDeck(key);
    setDeckError(null);
    const sent = connectionRef.current?.send({
      type: "deck",
      v: PROTOCOL_VERSION,
      deck: deckChoiceOf(option, seatCosmetics),
    });
    if (!sent) setError("Not connected to the game server.");
    else setError(null);
  };

  const leaveRoom = () => {
    // O assento (e a sessão guardada) é da outra aba: só sai desta tela.
    if (replaced) {
      router.push("/online?view=room");
      return;
    }
    disposedRef.current = true;
    setMatchFoundOpen(false);
    // Sair da sala volta ao modo Friend; sair de uma partida volta à busca, como antes.
    const next = controllerRef.current === null ? "/online?view=room" : "/online";
    const connection = connectionRef.current;
    const token = tokenRef.current;
    const sent = connection?.send({ type: "leave", v: PROTOCOL_VERSION }) === true;
    connection?.dispose();
    connectionRef.current = null;
    controllerRef.current = null;
    if ((!sent || navigator.onLine === false) && token !== null) {
      sendFarewell(code, token, readOnlineAuthToken(serverAuthToken));
    }
    clearOnlineSession(code);
    clearPendingMatch();
    router.push(next);
  };

  const useHere = () => {
    replacedRef.current = false;
    setReplaced(false);
    setError(null);
    setTakeover((value) => value + 1);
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

  if (!validCode) return null;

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

  if (room === null && error !== null) {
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
    <RoomTable
      code={code}
      room={room}
      seat={seat}
      connection={shownStatus}
      decks={decks}
      deckKey={selectedDeck ?? equippedKey ?? defaultDeckOptionKey(seat ?? "p1")}
      legends={legends}
      savedDecksUnavailable={savedDecksUnavailable}
      betaAccess={betaAccess}
      unreadyPending={unready}
      deckError={deckError}
      error={replaced ? null : error}
      replaced={replaced}
      onSelectDeck={selectDeck}
      onReady={sendReady}
      onLeave={leaveRoom}
      onUseHere={useHere}
    />
  );
}
