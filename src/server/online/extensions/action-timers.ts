/**
 * Extensão I6a: timeouts de ação das salas online (F7 D6, seção 9 de
 * docs/online-architecture.md).
 *
 * Cada assento conectado com ação legal ganha um deadline por ação
 * (`MatchClocks.actionDeadlineAt`) e um timer do `RoomRuntime`. Quando o timer
 * expira, a extensão aplica `chooseTimeoutIntent` pelo caminho autoritativo
 * (`applyIntentEnvelope`), que é sempre legal e nunca `concede`. Assento
 * ausente não tem deadline nem timer; o resume rearma a partir do instante da
 * reconexão. Partida encerrada, sala descartada ou partida nova (rematch)
 * cancelam todos os timers.
 */

import type { Seat, TurnPhase } from "@/lib/sim/engine";
import { chooseTimeoutIntent, type MatchClocks } from "@/lib/sim/online";
import { applyIntentEnvelope } from "../room-match";
import { SEATS } from "../room-support";
import type { RoomRuntime } from "../room-runtime";
import type { ActiveRoom, RoomScheduleHandle } from "../room-types";
import type { RoomExtension } from "./types";

interface TimerState {
  matchId: string | null;
  seq: number | null;
  phase: TurnPhase | null;
  timers: Partial<Record<Seat, RoomScheduleHandle>>;
  deadlines: Partial<Record<Seat, number>>;
}

function emptyClocks(): MatchClocks {
  return { actionDeadlineAt: {}, disconnectDeadlineAt: {} };
}

export function createActionTimersExtension(rt: RoomRuntime): RoomExtension {
  const states = new WeakMap<ActiveRoom, TimerState>();

  function stateOf(room: ActiveRoom): TimerState {
    let state = states.get(room);
    if (state === undefined) {
      state = { matchId: null, seq: null, phase: null, timers: {}, deadlines: {} };
      states.set(room, state);
    }
    return state;
  }

  function clearTimers(state: TimerState): void {
    for (const seat of SEATS) {
      state.timers[seat]?.cancel();
      delete state.timers[seat];
      delete state.deadlines[seat];
    }
  }

  function arm(
    room: ActiveRoom,
    state: TimerState,
    seat: Seat,
    matchId: string,
    seq: number,
  ): void {
    const deadline = rt.now() + rt.actionTimeoutMs;
    state.deadlines[seat] = deadline;
    state.timers[seat] = rt.schedule(() => {
      void rt.enqueueRoom(room, async () => {
        try {
          const current = states.get(room);
          if (current === undefined) return;
          const session = room.session;
          if (room.status !== "playing" || session === null) return;
          if (session.matchId !== matchId) return;
          if (room.conns[seat] === undefined) return;
          if (current.deadlines[seat] !== deadline) return;
          delete current.timers[seat];
          delete current.deadlines[seat];
          const seqNow = session.seq;
          const intent = chooseTimeoutIntent(session.state, seat, session.defs);
          if (intent === null) {
            sync(room);
            return;
          }
          const outcome = await applyIntentEnvelope(rt, room, seat, {
            intentId: `timeout:${matchId}:${seq}:${seat}:${deadline}`,
            expectedSeq: seqNow,
            intent,
          });
          if (!outcome.ok) {
            rt.onError(
              new Error(`Action timeout intent was rejected (${outcome.code}): ${outcome.message}`),
            );
            sync(room);
          } else if (outcome.duplicate) {
            sync(room);
          }
        } catch (error) {
          rt.onError(error);
          sync(room);
        }
      });
    }, rt.actionTimeoutMs);
  }

  function sync(room: ActiveRoom): MatchClocks {
    const state = stateOf(room);
    const session = room.session;
    if (room.status !== "playing" || session === null || session.state.status.kind === "finished") {
      clearTimers(state);
      state.matchId = null;
      state.seq = null;
      state.phase = null;
      return emptyClocks();
    }
    const matchId = session.matchId;
    const seq = session.seq;
    const phase = session.state.turn.phase;
    // #1030: no mulligan simultâneo cada assento pendente mantém o seu prazo
    // quando o outro assenta uma escolha; fora dele cada ação reinicia os clocks.
    const keepMulliganTimers =
      state.matchId === matchId && state.phase === "mulligan" && phase === "mulligan";
    if (state.matchId !== matchId || (state.seq !== seq && !keepMulliganTimers)) {
      clearTimers(state);
    }
    state.matchId = matchId;
    state.seq = seq;
    state.phase = phase;
    const wanted = new Set<Seat>();
    for (const seat of SEATS) {
      if (room.conns[seat] === undefined) continue;
      const legal = session.legalFor(seat);
      if (legal.some((intent) => intent.type !== "concede")) wanted.add(seat);
    }
    for (const seat of SEATS) {
      if (wanted.has(seat)) {
        if (state.timers[seat] === undefined) arm(room, state, seat, matchId, seq);
      } else if (state.timers[seat] !== undefined || state.deadlines[seat] !== undefined) {
        state.timers[seat]?.cancel();
        delete state.timers[seat];
        delete state.deadlines[seat];
      }
    }
    return { actionDeadlineAt: { ...state.deadlines }, disconnectDeadlineAt: {} };
  }

  return {
    name: "action-timers",
    clocks(room) {
      return sync(room);
    },
    onMatchStarted(room) {
      sync(room);
    },
    onMatchFinished(room) {
      sync(room);
    },
    onStateCommitted(room) {
      sync(room);
    },
    onStateSynced(room) {
      sync(room);
    },
    onSeatConnected(room) {
      sync(room);
    },
    onSeatDisconnected(room) {
      sync(room);
    },
    onRoomDiscarded(room) {
      const state = states.get(room);
      if (state === undefined) return;
      clearTimers(state);
      states.delete(room);
    },
  };
}
