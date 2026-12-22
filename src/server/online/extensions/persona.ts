/**
 * Extensão das personas (issue #1315, parte 1/5): joga o assento marcado como
 * persona nos moldes de um jogador (vê só a própria projeção `botInput`),
 * respeitando o ritmo da persona e o relógio do servidor; desiste de partida
 * perdida e responde ao pedido de Rematch (às vezes recusa). Também mantém a
 * presença do assento como conectada para a UI, sem qualquer etiqueta.
 *
 * A partida continua autoritativa no `MatchSession`/`room-match`: cada jogada
 * da persona entra por `applyIntentEnvelope` (strict, persistido), e por isso
 * sobrevive a restart/reidratação, spectators e Rematch.
 */

import type { Seat } from "@/lib/sim/engine";
import { chooseTimeoutIntent, type RoomRecord } from "@/lib/sim/online";
import {
  buildPersonaInput,
  choosePersonaIntent,
  findPersona,
  personaAcceptsRematch,
  personaActionableCount,
  personaRematchDelayMs,
  personaTurnDelayMs,
} from "../personas";
import { applyIntentEnvelope } from "../room-match";
import { castRematchVote } from "../handlers/rematch";
import { SEATS } from "../room-support";
import type { RoomRuntime } from "../room-runtime";
import type { ActiveRoom, RoomScheduleHandle } from "../room-types";
import type { RoomExtension } from "./types";

interface PendingMove {
  readonly matchId: string;
  readonly seq: number;
  readonly delayMs: number;
  readonly handle: RoomScheduleHandle;
}

interface PendingRematch {
  readonly matchId: string;
  readonly votesKey: string;
  readonly handle: RoomScheduleHandle;
}

interface RejectionState {
  readonly matchId: string;
  readonly seq: number;
  readonly count: number;
}

interface PersonaRoomState {
  readonly moves: Map<Seat, PendingMove>;
  readonly rematches: Map<Seat, PendingRematch>;
  readonly rejections: Map<Seat, RejectionState>;
  loggedMatchId: string | null;
}

function personaOfRoomSeat(room: ActiveRoom, seat: Seat) {
  const personaId = room.seats[seat]?.personaId;
  if (personaId === undefined) return null;
  const persona = findPersona(personaId);
  return persona === undefined ? null : persona;
}

/** Uma persona só pode jogar uma partida por vez, inclusive contra um Rematch. */
function personaPlayingElsewhere(rt: RoomRuntime, room: ActiveRoom, personaId: string): boolean {
  for (const other of rt.roomsByCode.values()) {
    if (other === room || other.status !== "playing") continue;
    for (const seat of SEATS) {
      if (other.seats[seat]?.personaId === personaId) return true;
    }
  }
  return false;
}

export function createPersonaExtension(rt: RoomRuntime): RoomExtension {
  const states = new WeakMap<ActiveRoom, PersonaRoomState>();

  const stateOf = (room: ActiveRoom): PersonaRoomState => {
    let state = states.get(room);
    if (state === undefined) {
      state = {
        moves: new Map(),
        rematches: new Map(),
        rejections: new Map(),
        loggedMatchId: null,
      };
      states.set(room, state);
    }
    return state;
  };

  const clearMove = (state: PersonaRoomState, seat: Seat): void => {
    const pending = state.moves.get(seat);
    if (pending === undefined) return;
    pending.handle.cancel();
    state.moves.delete(seat);
  };

  const clearMoves = (state: PersonaRoomState): void => {
    for (const seat of SEATS) clearMove(state, seat);
  };

  const clearRematch = (state: PersonaRoomState, seat: Seat): void => {
    const pending = state.rematches.get(seat);
    if (pending === undefined) return;
    pending.handle.cancel();
    state.rematches.delete(seat);
  };

  const clearRematches = (state: PersonaRoomState): void => {
    for (const seat of SEATS) clearRematch(state, seat);
  };

  const clearRejections = (state: PersonaRoomState): void => {
    state.rejections.clear();
  };

  /**
   * A persona declining a rematch leaves the room like a player who walked
   * away: its internal marker is dropped (so presence/room view show the seat
   * disconnected and handleRematch uses the opponent-gone path), votes are
   * cleared and the room record is persisted without the marker.
   */
  const personaLeavesRoom = async (room: ActiveRoom, seat: Seat): Promise<void> => {
    const state = stateOf(room);
    clearMove(state, seat);
    clearRematch(state, seat);
    const strip = (value: {
      readonly name: string;
      readonly tokenHash: string;
      readonly accountId?: string;
    }): {
      readonly name: string;
      readonly tokenHash: string;
      readonly accountId?: string;
    } => ({
      name: value.name,
      tokenHash: value.tokenHash,
      ...(value.accountId === undefined ? {} : { accountId: value.accountId }),
    });
    const runtimeSeat = room.seats[seat];
    if (runtimeSeat !== undefined) {
      room.seats = { ...room.seats, [seat]: strip(runtimeSeat) };
    }
    const recordSeat = room.record.seats[seat];
    if (recordSeat !== undefined) {
      room.record = {
        ...room.record,
        seats: { ...room.record.seats, [seat]: strip(recordSeat) },
      };
    }
    const nextRecord: RoomRecord = { ...room.record, rematchVotes: [] };
    room.record = nextRecord;
    room.rematch = { status: "idle", votes: [] };
    try {
      await rt.store.updateRoom(nextRecord);
    } catch (error) {
      rt.onError(error);
    }
    rt.broadcastPresence(room);
    rt.broadcastRematch(room);
    rt.broadcastRoom(room);
  };

  const logPersonaMatch = (room: ActiveRoom, state: PersonaRoomState): void => {
    const matchId = room.session?.matchId ?? null;
    if (matchId === null || state.loggedMatchId === matchId) return;
    state.loggedMatchId = matchId;
    for (const seat of SEATS) {
      const persona = personaOfRoomSeat(room, seat);
      if (persona === null) continue;
      rt.logger.info("persona_seat_assigned", {
        roomCode: room.record.code,
        matchId,
        seat,
        personaId: persona.id,
        nick: persona.nick,
        deckId: persona.tournamentDeckId,
        mode: room.record.mode,
      });
    }
  };

  function scheduleRematch(room: ActiveRoom, state: PersonaRoomState): void {
    if (!rt.personaSettings.enabled) return;
    const session = room.session;
    if (
      room.status !== "finished" ||
      session === null ||
      session.state.status.kind !== "finished"
    ) {
      clearRematches(state);
      return;
    }
    if (room.rematch.status !== "waiting") {
      clearRematches(state);
      return;
    }
    const matchId = session.matchId;
    const votesKey = [...room.rematch.votes].sort().join(",");
    for (const seat of SEATS) {
      const persona = personaOfRoomSeat(room, seat);
      if (persona === null) continue;
      if (room.rematch.votes.includes(seat)) {
        clearRematch(state, seat);
        continue;
      }
      const humanVoted = room.rematch.votes.some((other) => {
        if (other === seat) return false;
        return room.seats[other]?.personaId === undefined;
      });
      if (!humanVoted) continue;
      const existing = state.rematches.get(seat);
      if (existing !== undefined) {
        if (existing.matchId === matchId && existing.votesKey === votesKey) continue;
        clearRematch(state, seat);
      }
      const delayMs = personaRematchDelayMs(persona, rt.personaSettings.turnTimeScale);
      const pending: PendingRematch = {
        matchId,
        votesKey,
        handle: rt.schedule(() => {
          void rt
            .enqueueRoom(room, async () => {
              try {
                if (state.rematches.get(seat)?.handle !== pending.handle) return;
                state.rematches.delete(seat);
                const activeSession = room.session;
                if (
                  room.status !== "finished" ||
                  activeSession === null ||
                  activeSession.matchId !== matchId ||
                  activeSession.state.status.kind !== "finished"
                ) {
                  return;
                }
                if (room.rematch.status !== "waiting" || room.rematch.votes.includes(seat)) return;
                if (room.rematch.votes.length === 0) return;
                if (personaPlayingElsewhere(rt, room, persona.id)) {
                  rt.logger.info("persona_rematch_declined", {
                    roomCode: room.record.code,
                    matchId,
                    seat,
                    personaId: persona.id,
                    reason: "playing_elsewhere",
                  });
                  await personaLeavesRoom(room, seat);
                  return;
                }
                const accepts = personaAcceptsRematch(
                  persona,
                  matchId,
                  rt.personaSettings.rematchRefuseRate,
                );
                if (!accepts) {
                  rt.logger.info("persona_rematch_declined", {
                    roomCode: room.record.code,
                    matchId,
                    seat,
                    personaId: persona.id,
                  });
                  await personaLeavesRoom(room, seat);
                  return;
                }
                const result = await castRematchVote(rt, room, seat);
                if (!result.ok) {
                  rt.onError(
                    new Error(`Persona rematch vote failed (${result.code}): ${result.message}`),
                  );
                }
              } catch (error) {
                rt.onError(error);
                sync(room);
              }
            })
            .catch((error: unknown) => rt.onError(error));
        }, delayMs),
      };
      state.rematches.set(seat, pending);
    }
  }

  async function runMove(
    room: ActiveRoom,
    state: PersonaRoomState,
    seat: Seat,
    pending: PendingMove,
  ): Promise<void> {
    const persona = personaOfRoomSeat(room, seat);
    if (persona === null) return;
    const session = room.session;
    if (
      room.status !== "playing" ||
      session === null ||
      session.matchId !== pending.matchId ||
      session.seq !== pending.seq ||
      session.state.status.kind === "finished"
    ) {
      sync(room);
      return;
    }
    const startedAt = performance.now();
    const cpuStartedAt = process.cpuUsage();
    let optionCount = 0;
    let thinkMs = 0;
    let ok = false;
    try {
      const input = buildPersonaInput(session.state, seat, session.defs, persona, {
        matchId: session.matchId,
        legal: session.legalFor(seat),
      });
      optionCount = personaActionableCount(input.legal);
      if (optionCount === 0) {
        sync(room);
        return;
      }
      const thinkStartedAt = performance.now();
      const intent = choosePersonaIntent(input, persona, pending.matchId, rt.personaPlayer);
      thinkMs = Math.max(0, performance.now() - thinkStartedAt);
      const outcome = await applyIntentEnvelope(rt, room, seat, {
        intentId: `persona:${session.matchId}:${pending.seq}:${seat}:${persona.id}`,
        expectedSeq: pending.seq,
        intent,
      });
      ok = outcome.ok;
      if (!outcome.ok) {
        const previous = state.rejections.get(seat);
        const attempt =
          previous !== undefined &&
          previous.matchId === pending.matchId &&
          previous.seq === pending.seq
            ? previous.count + 1
            : 1;
        state.rejections.set(seat, {
          matchId: pending.matchId,
          seq: pending.seq,
          count: attempt,
        });
        rt.onError(new Error(`Persona intent was rejected (${outcome.code}): ${outcome.message}`));
        rt.logger.warn("persona_intent_rejected", {
          roomCode: room.record.code,
          matchId: pending.matchId,
          seat,
          personaId: persona.id,
          seq: pending.seq,
          attempt,
          code: outcome.code,
          message: outcome.message,
        });
        if (attempt < 2) {
          sync(room);
          return;
        }
        // Second refusal on the same seq: one safe legal move instead of
        // looping the same deterministic choice forever. Read the authoritative
        // session (rollback replaced it after the rejected storage write).
        const safeSession = room.session;
        if (
          safeSession === null ||
          safeSession.matchId !== pending.matchId ||
          safeSession.seq !== pending.seq
        ) {
          return;
        }
        const safeIntent = chooseTimeoutIntent(safeSession.state, seat, safeSession.defs);
        if (safeIntent === null) {
          rt.logger.warn("persona_safe_move_unavailable", {
            roomCode: room.record.code,
            matchId: pending.matchId,
            seat,
            personaId: persona.id,
            seq: pending.seq,
          });
          return;
        }
        rt.logger.warn("persona_safe_move", {
          roomCode: room.record.code,
          matchId: pending.matchId,
          seat,
          personaId: persona.id,
          seq: pending.seq,
          attempt,
          intentType: safeIntent.type,
        });
        const safeOutcome = await applyIntentEnvelope(rt, room, seat, {
          intentId: `persona-safe:${pending.matchId}:${pending.seq}:${seat}:${persona.id}`,
          expectedSeq: pending.seq,
          intent: safeIntent,
        });
        if (!safeOutcome.ok) {
          rt.onError(
            new Error(
              `Persona safe intent was rejected (${safeOutcome.code}): ${safeOutcome.message}`,
            ),
          );
          rt.logger.warn("persona_safe_move_rejected", {
            roomCode: room.record.code,
            matchId: pending.matchId,
            seat,
            personaId: persona.id,
            seq: pending.seq,
            code: safeOutcome.code,
            message: safeOutcome.message,
          });
          return;
        }
        state.rejections.delete(seat);
        ok = safeOutcome.ok;
        if (safeOutcome.duplicate) sync(room);
      } else {
        state.rejections.delete(seat);
        if (outcome.duplicate) sync(room);
      }
    } catch (error) {
      rt.onError(error);
      sync(room);
    } finally {
      const blockMs = Math.max(0, performance.now() - startedAt);
      const cpu = process.cpuUsage(cpuStartedAt);
      rt.onPersonaAction?.({
        roomCode: room.record.code,
        seat,
        personaId: persona.id,
        matchId: pending.matchId,
        seq: pending.seq,
        optionCount,
        delayMs: pending.delayMs,
        thinkMs,
        blockMs,
        cpuMs: (cpu.user + cpu.system) / 1000,
        ok,
      });
    }
  }

  function sync(room: ActiveRoom): void {
    const state = stateOf(room);
    if (!rt.personaSettings.enabled) {
      clearMoves(state);
      clearRematches(state);
      return;
    }
    const session = room.session;
    const personaSeats = SEATS.filter((seat) => room.seats[seat]?.personaId !== undefined);
    if (personaSeats.length === 0) {
      clearMoves(state);
      clearRematches(state);
      return;
    }
    if (room.status !== "playing" || session === null || session.state.status.kind === "finished") {
      clearMoves(state);
      return;
    }
    logPersonaMatch(room, state);
    const matchId = session.matchId;
    const seq = session.seq;
    for (const seat of SEATS) {
      if (!personaSeats.includes(seat)) {
        clearMove(state, seat);
        continue;
      }
      const pending = state.moves.get(seat);
      if (pending !== undefined) {
        if (pending.matchId === matchId && pending.seq === seq) continue;
        clearMove(state, seat);
      }
      const persona = personaOfRoomSeat(room, seat);
      if (persona === null) continue;
      const legal = session.legalFor(seat);
      const optionCount = personaActionableCount(legal);
      if (optionCount === 0) continue;
      const lastIntent = session.lastIntent();
      const continuesTurn =
        session.state.status.kind === "playing" &&
        session.state.turn.turnPlayer === seat &&
        lastIntent !== undefined &&
        lastIntent.seat === seat &&
        lastIntent.type !== "endTurn";
      const delayMs = personaTurnDelayMs({
        persona,
        optionCount,
        actionTimeoutMs: rt.actionTimeoutMs,
        scale: rt.personaSettings.turnTimeScale,
        matchId,
        seq,
        continuesTurn,
      });
      const next: PendingMove = {
        matchId,
        seq,
        delayMs,
        handle: rt.schedule(() => {
          void rt
            .enqueueRoom(room, async () => {
              if (state.moves.get(seat) !== next) return;
              state.moves.delete(seat);
              await runMove(room, state, seat, next);
            })
            .catch((error: unknown) => rt.onError(error));
        }, delayMs),
      };
      state.moves.set(seat, next);
    }
  }

  return {
    name: "persona",
    decoratePresence(room, base) {
      let changed = false;
      const seats = { ...base.seats };
      for (const seat of SEATS) {
        if (room.seats[seat]?.personaId === undefined) continue;
        if (seats[seat].connected) continue;
        seats[seat] = { ...seats[seat], connected: true };
        changed = true;
      }
      return changed ? { ...base, seats } : base;
    },
    decorateRoomView(room, base) {
      const seats = { ...base.seats };
      let changed = false;
      for (const seat of SEATS) {
        if (room.seats[seat]?.personaId === undefined) continue;
        const view = seats[seat];
        if (view === undefined || view.connected) continue;
        seats[seat] = { ...view, connected: true };
        changed = true;
      }
      return changed ? { ...base, seats } : base;
    },
    onMatchStarted(room) {
      const state = stateOf(room);
      clearMoves(state);
      clearRematches(state);
      clearRejections(state);
      state.loggedMatchId = null;
      logPersonaMatch(room, state);
      sync(room);
    },
    onMatchFinished(room) {
      const state = stateOf(room);
      clearMoves(state);
      clearRematches(state);
    },
    onStateCommitted(room, info) {
      if (info.finished) {
        const state = stateOf(room);
        clearMoves(state);
        return;
      }
      sync(room);
    },
    onStateSynced(room) {
      sync(room);
    },
    onRoomLoaded(room) {
      sync(room);
    },
    onSeatConnected(room) {
      sync(room);
    },
    onSeatDisconnected(room) {
      // Presença de persona não depende de socket; mantém o ritmo.
      sync(room);
    },
    onRematchBroadcast(room) {
      scheduleRematch(room, stateOf(room));
    },
    onRoomDiscarded(room) {
      const state = states.get(room);
      if (state === undefined) return;
      clearMoves(state);
      clearRematches(state);
      clearRejections(state);
      states.delete(room);
    },
  };
}
