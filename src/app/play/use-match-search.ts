"use client";

/**
 * Os sockets e relógios da busca na mesa (#1302): a fila (`connectQuickMatch`),
 * a reconexão com espera crescente e, na partida encontrada, a conexão da sala
 * que traz o nome e a Legend do oponente. As regras ficam em `search-model`.
 */

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import {
  clearOnlineSession,
  clearPendingMatch,
  markMatchFoundSeen,
  normalizeOnlineName,
  onlineWsUrl,
  readOnlineAuthToken,
  writeMatchOrigin,
  writeOnlineSession,
  writePendingMatch,
} from "@/app/online/online-session";
import { deckChoiceOf, deckOptionKey, type OnlineDeckOption } from "@/app/online/online-decks";
import type { SeatCosmetics } from "@/lib/cosmetics";
import {
  connectQuickMatch,
  queueJoinMessage,
  type QuickMatchClient,
} from "@/lib/sim/client/online/extensions/queue";
import type { Seat } from "@/lib/sim/engine";
import {
  PROTOCOL_VERSION,
  type MatchMode,
  type PresenceView,
  type RoomView,
  type ServerMessage,
} from "@/lib/sim/online";
import { connectOnline, type OnlineConnection } from "@/lib/sim/online/connection";
import {
  IDLE,
  RECONNECT_BACKOFF_MS,
  RECONNECT_LIMIT_MS,
  remainingSeconds,
  searchReducer,
  type SearchNotice,
} from "./search-model";

/** Sem resposta da fila depois disto, o servidor é dado como fora do ar. */
const CONNECT_LIMIT_MS = 15_000;
/** Sem a sala depois disto, abre a partida direto (o aviso fica na sala). */
const ROOM_LIMIT_MS = 5_000;
/** Quem aperta "Enter now" reconecta na sala: esse intervalo não é uma queda. */
const AWAY_NOTICE_MS = 1_000;
/** Tolerância do oponente fora antes de voltar para a fila. */
export const OPPONENT_LEFT_ABORT_MS = 3_500;
/** Sem resposta ao cancelamento, fecha o socket: isso já tira da fila. */
const CANCEL_LIMIT_MS = 3_000;

export interface SearchSetup {
  readonly decks: readonly OnlineDeckOption[];
  readonly accountName: string;
  readonly seatCosmetics: SeatCosmetics;
  /** Access token da sessão para o handshake WS. */
  readonly authToken?: string;
}

interface Target {
  readonly mode: MatchMode;
  readonly deckKey: string;
  readonly bestOf?: 3;
}

type QueueMessage = Extract<ServerMessage, { type: "queue" }>;

const otherSeat = (seat: Seat): Seat => (seat === "p1" ? "p2" : "p1");

export function useMatchSearch(setup: SearchSetup, online: boolean) {
  const router = useRouter();
  const [search, dispatch] = useReducer(searchReducer, IDLE);
  const [now, setNow] = useState(() => Date.now());

  const client = useRef<QuickMatchClient | null>(null);
  const room = useRef<OnlineConnection | null>(null);
  const timers = useRef(new Map<string, number>());
  const target = useRef<Target | null>(null);
  const joined = useRef(false);
  const paused = useRef(false);
  const attempt = useRef(0);
  const match = useRef<{ code: string; opponent: string } | null>(null);
  const entering = useRef(false);
  /** A pessoa cancelou e a fila ainda não respondeu: daqui não se volta a procurar. */
  const cancelled = useRef(false);

  const stopTimer = useCallback((name: string) => {
    const timer = timers.current.get(name);
    if (timer !== undefined) window.clearTimeout(timer);
    timers.current.delete(name);
  }, []);

  const startTimer = useCallback(
    (name: string, ms: number, run: () => void) => {
      stopTimer(name);
      timers.current.set(name, window.setTimeout(run, ms));
    },
    [stopTimer],
  );

  const closeQueue = useCallback(() => {
    client.current?.dispose();
    client.current = null;
    stopTimer("connect");
    stopTimer("retry");
  }, [stopTimer]);

  const closeRoom = useCallback(() => {
    room.current?.dispose();
    room.current = null;
    stopTimer("room");
    stopTimer("away");
    stopTimer("abort");
  }, [stopTimer]);

  const reset = useCallback(() => {
    closeQueue();
    closeRoom();
    stopTimer("giveUp");
    stopTimer("cancel");
    cancelled.current = false;
    target.current = null;
    match.current = null;
    joined.current = false;
    paused.current = false;
    entering.current = false;
  }, [closeQueue, closeRoom, stopTimer]);

  const endCancel = useCallback(() => {
    reset();
    dispatch({ type: "cancelled" });
  }, [reset]);

  const fail = useCallback(
    (code: string, message?: string) => {
      reset();
      dispatch({ type: "failed", code, ...(message === undefined ? {} : { message }) });
    },
    [reset],
  );

  // As funções que se chamam em círculo (fila → sala → fila) passam por aqui.
  const flow = useRef<{
    join: () => void;
    drop: () => void;
    start: (mode: MatchMode, deckKey: string, bestOf?: 3, left?: string | null) => void;
  }>({ join: () => {}, drop: () => {}, start: () => {} });

  const openRoom = useCallback(
    (code: string, seat: Seat, token: string, points: number | undefined) => {
      const authToken = readOnlineAuthToken(setup.authToken);
      let view: RoomView | null = null;
      let presence: PresenceView | null = null;
      let shown = false;
      let away = false;
      const open = () => router.push(`/online/room/${code}`);
      const leave = () => {
        const name = match.current?.opponent ?? null;
        const current = target.current;
        room.current?.send({ type: "leave", v: PROTOCOL_VERSION });
        clearOnlineSession(code);
        clearPendingMatch();
        if (current !== null) {
          flow.current.start(current.mode, current.deckKey, current.bestOf, name);
        }
      };
      const read = () => {
        if (view === null) return;
        const opponent = otherSeat(seat);
        const member = view.seats[opponent];
        if (!shown) {
          shown = true;
          stopTimer("room");
          const name = member?.name?.trim() || "Opponent";
          match.current = { code, opponent: name };
          markMatchFoundSeen(code);
          writePendingMatch(code);
          const legend = member?.deck?.legend;
          const rating = points ?? view.ratings?.[opponent];
          dispatch({
            type: "found",
            now: Date.now(),
            roomCode: code,
            seat,
            opponent: {
              name,
              ...(legend === undefined ? {} : { legend }),
              ...(rating === undefined ? {} : { points: rating }),
            },
          });
          setNow(Date.now());
        }
        const gone = member?.connected === false || presence?.seats[opponent]?.connected === false;
        if (gone === away || entering.current) return;
        away = gone;
        if (gone) {
          startTimer("away", AWAY_NOTICE_MS, () =>
            dispatch({ type: "presence", connected: false, now: Date.now() }),
          );
          startTimer("abort", OPPONENT_LEFT_ABORT_MS, leave);
        } else {
          stopTimer("away");
          stopTimer("abort");
          dispatch({ type: "presence", connected: true, now: Date.now() });
        }
      };
      startTimer("room", ROOM_LIMIT_MS, open);
      room.current = connectOnline({
        url: onlineWsUrl(),
        hello: () => ({
          type: "hello",
          v: PROTOCOL_VERSION,
          action: "resume",
          roomCode: code,
          token,
          ...(authToken === undefined ? {} : { authToken }),
        }),
        handlers: {
          onStatus: () => {},
          onMessage(message) {
            if (message.type === "welcome" || message.type === "room") {
              if (message.room.status === "closed") {
                leave();
                return;
              }
              view = message.room;
              if (message.type === "welcome") presence = message.snapshot?.presence ?? null;
              read();
            } else if (message.type === "matchStart") {
              presence = message.snapshot.presence;
              read();
            } else if (message.type === "presence") {
              presence = message.presence;
              read();
            } else if (message.type === "error" && !shown) {
              open();
            }
          },
        },
      });
    },
    [router, setup.authToken, startTimer, stopTimer],
  );

  const onQueue = useCallback(
    (message: QueueMessage) => {
      if (message.state === "waiting") {
        if (cancelled.current) return;
        joined.current = true;
        paused.current = false;
        attempt.current = 0;
        stopTimer("connect");
        stopTimer("giveUp");
        dispatch({
          type: "waiting",
          now: Date.now(),
          ...(message.rating === undefined ? {} : { rating: message.rating.rating }),
        });
        setNow(Date.now());
      } else if (message.state === "cancelled") {
        endCancel();
      } else if (
        message.roomCode !== undefined &&
        message.seat !== undefined &&
        message.token !== undefined
      ) {
        const { roomCode, seat, token, ratings } = message;
        const current = target.current;
        if (current === null) return;
        closeQueue();
        stopTimer("giveUp");
        // A partida saiu antes do cancelamento chegar: ela vale.
        stopTimer("cancel");
        cancelled.current = false;
        writeOnlineSession(roomCode, token, seat);
        writeMatchOrigin(roomCode, {
          kind: "queue",
          mode: current.mode,
          ...(current.bestOf === undefined ? {} : { bestOf: current.bestOf }),
          ...(current.deckKey === "" ? {} : { deckKey: current.deckKey }),
          ...(ratings === undefined ? {} : { ratings }),
        });
        openRoom(roomCode, seat, token, ratings?.[otherSeat(seat)]);
      }
    },
    [closeQueue, endCancel, openRoom, stopTimer],
  );

  const retryLater = useCallback(() => {
    closeQueue();
    const wait = RECONNECT_BACKOFF_MS[Math.min(attempt.current, RECONNECT_BACKOFF_MS.length - 1)]!;
    attempt.current += 1;
    startTimer("retry", wait, () => flow.current.join());
  }, [closeQueue, startTimer]);

  const drop = useCallback(() => {
    if (!paused.current) {
      paused.current = true;
      attempt.current = 0;
      dispatch({ type: "dropped", now: Date.now() });
      startTimer("giveUp", RECONNECT_LIMIT_MS, () => fail("network"));
    }
    retryLater();
  }, [fail, retryLater, startTimer]);

  const join = useCallback(() => {
    const current = target.current;
    if (current === null) return;
    closeQueue();
    const option = setup.decks.find((deck) => deckOptionKey(deck) === current.deckKey);
    const authToken = readOnlineAuthToken(setup.authToken);
    const name = normalizeOnlineName(setup.accountName) ?? "Player";
    const message = queueJoinMessage({
      mode: current.mode,
      ...(current.bestOf === undefined ? {} : { bestOf: current.bestOf }),
      name,
      ...(option === undefined ? {} : { deck: deckChoiceOf(option, setup.seatCosmetics) }),
      ...(authToken === undefined ? {} : { authToken }),
    });
    const lost = () => {
      if (cancelled.current) endCancel();
      else if (joined.current) flow.current.drop();
      else fail("network");
    };
    try {
      const next = connectQuickMatch({
        url: onlineWsUrl(),
        onStatus(status) {
          if (client.current !== next) return;
          if (status === "connected" && !next.send(message)) lost();
          else if (status === "closed") lost();
        },
        onQueue(received) {
          if (client.current === next) onQueue(received);
        },
        onError(error) {
          if (client.current === next) fail(error.code, error.message);
        },
      });
      client.current = next;
      startTimer("connect", CONNECT_LIMIT_MS, lost);
    } catch {
      fail("network");
    }
  }, [closeQueue, endCancel, fail, onQueue, setup, startTimer]);

  const start = useCallback(
    (mode: MatchMode, deckKey: string, bestOf?: 3, left?: string | null) => {
      reset();
      const format = bestOf === undefined ? {} : { bestOf };
      target.current = { mode, deckKey, ...format };
      dispatch({
        type: "start",
        mode,
        deckKey,
        ...format,
        ...(left === undefined ? {} : { left }),
      });
      setNow(Date.now());
      flow.current.join();
    },
    [reset],
  );

  useEffect(() => {
    flow.current = { join, drop, start };
  }, [join, drop, start]);

  const cancel = useCallback(() => {
    const current = client.current;
    if (current !== null && !paused.current && current.cancel()) {
      cancelled.current = true;
      dispatch({ type: "cancelling" });
      startTimer("cancel", CANCEL_LIMIT_MS, endCancel);
      return;
    }
    endCancel();
  }, [endCancel, startTimer]);

  const enter = useCallback(() => {
    const found = match.current;
    if (found === null || entering.current) return;
    entering.current = true;
    stopTimer("away");
    stopTimer("abort");
    clearPendingMatch();
    // A conexão da sala só fecha quando esta tela sai, para o oponente não ver uma queda.
    router.push(`/online/room/${found.code}`);
  }, [router, stopTimer]);

  const dismiss = useCallback(() => dispatch({ type: "dismiss" }), []);
  const announce = useCallback((notice: SearchNotice) => dispatch({ type: "notice", notice }), []);

  // Sem rede o socket pode demorar a fechar: pausa já e volta junto com ela.
  useEffect(() => {
    if (!online && cancelled.current) {
      endCancel();
      return;
    }
    if (target.current === null || !joined.current || match.current !== null) return;
    if (!online) flow.current.drop();
    else if (paused.current) flow.current.join();
  }, [endCancel, online]);

  const running =
    (search.phase === "searching" && search.since !== null) ||
    (search.phase === "found" && search.deadline !== null);
  useEffect(() => {
    if (!running) return;
    const interval = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(interval);
  }, [running]);

  const ready = search.phase === "found" && search.connected && remainingSeconds(search, now) === 0;
  useEffect(() => {
    if (ready) enter();
  }, [ready, enter]);

  useEffect(() => reset, [reset]);

  return { search, now, start, cancel, enter, dismiss, announce };
}
