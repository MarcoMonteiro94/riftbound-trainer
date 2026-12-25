/**
 * Extensão das personas (issue #1315, parte 1/5): joga o assento marcado como
 * persona nos moldes de um jogador (vê só a própria projeção `botInput`),
 * respeitando o ritmo da persona e o relógio do servidor; desiste de partida
 * perdida e responde ao pedido de Rematch (às vezes recusa). Também mantém a
 * presença do assento como conectada para a UI, sem qualquer etiqueta.
 *
 * O perfil da partida (versão atual e prática, #1318) já vem no assento:
 * quem cria a sala lê antes, fora das filas (#1356); o Rematch faz o mesmo
 * antes do voto da persona. A escolha da jogada é feita em fatias
 * (`search-queue.ts`), começada assim que o estado chega e aplicada quando o
 * tempo da persona vence; sala com pessoa passa na frente e, vencido o prazo,
 * joga a heurística.
 *
 * A partida continua autoritativa no `MatchSession`/`room-match`: cada jogada
 * da persona entra por `applyIntentEnvelope` (strict, persistido), e por isso
 * sobrevive a restart/reidratação, spectators e Rematch.
 */

import { TOURNAMENT_DECKS, type SideboardSwap } from "@/lib/sim/cards";
import type { IntentInput, Seat } from "@/lib/sim/engine";
import { chooseTimeoutIntent, type RoomRecord } from "@/lib/sim/online";
import {
  buildPersonaInput,
  catalogProfile,
  findPersona,
  heuristicPersonaPlayer,
  openPersonaBrain,
  searchPersonaIntent,
  type Persona,
  type PersonaBrain,
  type PersonaSeatContext,
  drainSearch,
  personaAcceptsRematch,
  personaActionableCount,
  personaRematchDelayMs,
  personaTurnDelayMs,
  type PersonaMatchProfile,
} from "../personas";
import { personaSideboardSwaps } from "../personas/sideboard";
import {
  PERSONA_PEOPLE_SEARCH_DEADLINE_MS,
  PERSONA_SEARCH_DEADLINE_MS,
  type SearchDrop,
  type SearchOutcome,
} from "../search-queue";
import { applyIntentEnvelope, type ApplyIntentOutcome } from "../room-match";
import { castRematchVote } from "../handlers/rematch";
import { readySeriesSeat } from "../handlers/series";
import { seriesOf } from "../series";
import { SEATS } from "../room-support";
import type { RoomRuntime } from "../room-runtime";
import type { ActiveRoom, RoomScheduleHandle } from "../room-types";
import type { RoomExtension } from "./types";

interface PendingMove {
  readonly matchId: string;
  readonly seq: number;
  readonly delayMs: number;
  readonly handle: RoomScheduleHandle;
  readonly optionCount: number;
  /** `true` quando o estado mudou: a busca para na próxima fatia. */
  cancelled: boolean;
}

interface PendingRematch {
  readonly matchId: string;
  readonly votesKey: string;
  readonly handle: RoomScheduleHandle;
}

/** Espera inicial e teto ao repetir a mesma jogada depois de falha de gravação (#1477). */
export const PERSONA_STORAGE_RETRY_MIN_MS = 1_000;
export const PERSONA_STORAGE_RETRY_MAX_MS = 30_000;

function storageRetryDelayMs(failures: number): number {
  return Math.min(
    PERSONA_STORAGE_RETRY_MAX_MS,
    PERSONA_STORAGE_RETRY_MIN_MS * 2 ** Math.max(0, failures - 1),
  );
}

interface MoveInfo {
  readonly matchId: string;
  readonly seq: number;
  readonly optionCount: number;
  readonly delayMs: number;
}

interface MoveRequest {
  readonly intentId: string;
  readonly intent: IntentInput;
  readonly safe: boolean;
}

interface PendingRetry extends MoveInfo, MoveRequest {
  readonly failures: number;
  readonly handle: RoomScheduleHandle;
}

interface RejectionState {
  readonly matchId: string;
  readonly seq: number;
  readonly count: number;
}

interface PersonaRoomState {
  readonly moves: Map<Seat, PendingMove>;
  readonly retries: Map<Seat, PendingRetry>;
  readonly rematches: Map<Seat, PendingRematch>;
  readonly rejections: Map<Seat, RejectionState>;
  /** A sessão do planejador de cada assento vale para uma partida. */
  readonly brains: Map<Seat, { readonly matchId: string; readonly brain: PersonaBrain }>;
  loggedMatchId: string | null;
  /** Confirmações de melhor de 3 agendadas, uma por janela entre jogos. */
  readonly seriesReady: Map<string, RoomScheduleHandle>;
}

function personaOfRoomSeat(room: ActiveRoom, seat: Seat) {
  const personaId = room.seats[seat]?.personaId;
  if (personaId === undefined) return null;
  const persona = findPersona(personaId);
  return persona === undefined ? null : persona;
}

/** O deck que a persona joga nesta sala (pode não ser o do catálogo, #1318). */
function playedDeckId(room: ActiveRoom, seat: Seat, persona: Persona): string {
  const summary = room.resolvedDecks[seat]?.summary;
  const deck = TOURNAMENT_DECKS.find(
    (candidate) => candidate.legend === summary?.legend && candidate.champion === summary?.champion,
  );
  return deck?.id ?? persona.tournamentDeckId;
}

/** Guarda no assento o perfil e o nick com que a próxima partida começa. */
function setSeatProfile(
  room: ActiveRoom,
  seat: Seat,
  personaProfile: PersonaMatchProfile,
  nick: string | null,
): void {
  const runtimeSeat = room.seats[seat];
  const recordSeat = room.record.seats[seat];
  if (runtimeSeat === undefined || recordSeat === undefined) return;
  const next = { personaProfile, ...(nick === null ? {} : { name: nick }) };
  room.seats = { ...room.seats, [seat]: { ...runtimeSeat, ...next } };
  room.record = {
    ...room.record,
    seats: { ...room.record.seats, [seat]: { ...recordSeat, ...next } },
  };
}

/** Uma persona só pode jogar uma partida por vez, inclusive contra um Rematch. */
function personaPlayingElsewhere(rt: RoomRuntime, room: ActiveRoom, personaId: string): boolean {
  if (rt.personaProfiles.reservedIds().has(personaId)) return true;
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
        retries: new Map(),
        rematches: new Map(),
        seriesReady: new Map(),
        rejections: new Map(),
        brains: new Map(),
        loggedMatchId: null,
      };
      states.set(room, state);
    }
    return state;
  };

  const clearRetry = (state: PersonaRoomState, seat: Seat): void => {
    const pending = state.retries.get(seat);
    if (pending === undefined) return;
    pending.handle.cancel();
    state.retries.delete(seat);
  };

  const clearMove = (state: PersonaRoomState, seat: Seat): void => {
    clearRetry(state, seat);
    const pending = state.moves.get(seat);
    if (pending === undefined) return;
    pending.cancelled = true;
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
        nick: room.seats[seat]?.name,
        deckId: playedDeckId(room, seat, persona),
        mode: room.record.mode,
      });
    }
  };

  /** O perfil do Rematch; `null` quando a persona vai recusar. */
  async function rematchProfile(
    room: ActiveRoom,
    seat: Seat,
    persona: Persona,
    matchId: string,
  ): Promise<PersonaMatchProfile | null> {
    const legend = room.resolvedDecks[seat]?.summary.legend;
    if (
      legend === undefined ||
      personaPlayingElsewhere(rt, room, persona.id) ||
      !personaAcceptsRematch(persona, matchId, rt.personaSettings.rematchRefuseRate)
    ) {
      return null;
    }
    return rt.personaProfiles.profileFor(persona, legend, room.seats[seat]?.personaProfile);
  }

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
          const vote = (profile: PersonaMatchProfile | null): Promise<void> =>
            rt.enqueueRoom(room, async () => {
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
                if (profile !== null) {
                  setSeatProfile(room, seat, profile, rt.personaProfiles.nickOf(persona.id));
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
            });
          // O banco é lido fora da fila da sala, antes do voto que começa a partida.
          rt.trackBackground(rematchProfile(room, seat, persona, matchId).then(vote));
        }, delayMs),
      };
      state.rematches.set(seat, pending);
    }
  }

  function seatContext(
    room: ActiveRoom,
    seat: Seat,
    persona: Persona,
    againstPerson: boolean,
  ): PersonaSeatContext {
    const session = room.session!;
    const matchId = session.matchId;
    return {
      againstPerson,
      matchId,
      now: () => performance.now(),
      searchDeadlineMs: searchDeadlineMs(againstPerson),
      onTimeLimit: (cut) =>
        rt.logger.info("persona_search_time_limit", {
          roomCode: room.record.code,
          matchId,
          seat,
          personaId: persona.id,
          ...cut,
        }),
      onFallback: (fallback) =>
        rt.logger.info("persona_search_fallback", {
          roomCode: room.record.code,
          matchId,
          seat,
          personaId: persona.id,
          ...fallback,
        }),
      profile: room.seats[seat]?.personaProfile ?? catalogProfile(persona),
      ownDeck: session.config.players[seat],
    };
  }

  /** Prazo da busca: mais longo com pessoa, nunca mais que meio relógio de ação. */
  function searchDeadlineMs(againstPerson: boolean): number {
    const deadline = againstPerson ? PERSONA_PEOPLE_SEARCH_DEADLINE_MS : PERSONA_SEARCH_DEADLINE_MS;
    return rt.actionTimeoutMs > 0 ? Math.min(deadline, rt.actionTimeoutMs / 2) : deadline;
  }

  function brainFor(
    room: ActiveRoom,
    state: PersonaRoomState,
    seat: Seat,
    persona: Persona,
    againstPerson: boolean,
  ): PersonaBrain {
    const session = room.session!;
    const existing = state.brains.get(seat);
    if (existing !== undefined && existing.matchId === session.matchId) return existing.brain;
    const context = seatContext(room, seat, persona, againstPerson);
    const brain = openPersonaBrain(rt.personaPlayer, persona, context);
    state.brains.set(seat, { matchId: session.matchId, brain });
    return brain;
  }

  function logStorageRecovered(
    room: ActiveRoom,
    seat: Seat,
    personaId: string,
    move: MoveInfo,
    request: MoveRequest,
    failures: number,
    code?: string,
  ): void {
    rt.logger.info("persona_storage_recovered", {
      roomCode: room.record.code,
      matchId: move.matchId,
      seat,
      personaId,
      seq: move.seq,
      failures,
      safe: request.safe,
      ...(code === undefined ? {} : { code }),
    });
  }

  function scheduleStorageRetry(
    room: ActiveRoom,
    state: PersonaRoomState,
    seat: Seat,
    personaId: string,
    move: MoveInfo,
    request: MoveRequest,
    failures: number,
  ): void {
    const waitMs = storageRetryDelayMs(failures);
    const previous = state.retries.get(seat);
    if (previous !== undefined) {
      previous.handle.cancel();
      state.retries.delete(seat);
    }
    const retry: PendingRetry = {
      ...move,
      intentId: request.intentId,
      intent: request.intent,
      safe: request.safe,
      failures,
      handle: rt.schedule(() => {
        void rt
          .enqueueRoom(room, async () => {
            if (state.retries.get(seat) !== retry) return;
            state.retries.delete(seat);
            if (rt.roomsByCode.get(room.record.code) !== room) return;
            const session = room.session;
            if (
              room.status !== "playing" ||
              session === null ||
              session.matchId !== retry.matchId ||
              session.seq !== retry.seq ||
              session.state.status.kind === "finished"
            ) {
              sync(room);
              return;
            }
            const startedAt = performance.now();
            const cpuStartedAt = process.cpuUsage();
            let ok = false;
            try {
              const outcome = await applyIntentEnvelope(rt, room, seat, {
                intentId: retry.intentId,
                expectedSeq: retry.seq,
                intent: retry.intent,
              });
              ok = await settleIntent(
                room,
                state,
                seat,
                personaId,
                retry,
                retry,
                outcome,
                retry.failures,
              );
            } catch (error) {
              rt.onError(error);
              sync(room);
            } finally {
              const applyMs = Math.max(0, performance.now() - startedAt);
              const cpu = process.cpuUsage(cpuStartedAt);
              rt.onPersonaAction?.({
                roomCode: room.record.code,
                seat,
                personaId,
                matchId: retry.matchId,
                seq: retry.seq,
                optionCount: retry.optionCount,
                delayMs: retry.delayMs,
                thinkMs: 0,
                blockMs: applyMs,
                cpuMs: (cpu.user + cpu.system) / 1000,
                ok,
              });
            }
          })
          .catch((error: unknown) => rt.onError(error));
      }, waitMs),
    };
    state.retries.set(seat, retry);
  }

  async function settleIntent(
    room: ActiveRoom,
    state: PersonaRoomState,
    seat: Seat,
    personaId: string,
    move: MoveInfo,
    request: MoveRequest,
    outcome: ApplyIntentOutcome,
    failures: number,
  ): Promise<boolean> {
    if (outcome.ok) {
      if (failures > 0) logStorageRecovered(room, seat, personaId, move, request, failures);
      state.rejections.delete(seat);
      if (outcome.duplicate) sync(room);
      return true;
    }
    if (outcome.code === "storage_error") {
      const nextFailures = failures + 1;
      if (nextFailures === 1) {
        rt.logger.warn("persona_storage_retry", {
          roomCode: room.record.code,
          matchId: move.matchId,
          seat,
          personaId,
          seq: move.seq,
          failures: nextFailures,
          retryInMs: storageRetryDelayMs(nextFailures),
          safe: request.safe,
        });
      }
      scheduleStorageRetry(room, state, seat, personaId, move, request, nextFailures);
      return false;
    }
    if (failures > 0) {
      logStorageRecovered(room, seat, personaId, move, request, failures, outcome.code);
    }
    if (request.safe) {
      rt.onError(
        new Error(`Persona safe intent was rejected (${outcome.code}): ${outcome.message}`),
      );
      rt.logger.warn("persona_safe_move_rejected", {
        roomCode: room.record.code,
        matchId: move.matchId,
        seat,
        personaId,
        seq: move.seq,
        code: outcome.code,
        message: outcome.message,
      });
      return false;
    }
    const previous = state.rejections.get(seat);
    const attempt =
      previous !== undefined && previous.matchId === move.matchId && previous.seq === move.seq
        ? previous.count + 1
        : 1;
    state.rejections.set(seat, { matchId: move.matchId, seq: move.seq, count: attempt });
    rt.onError(new Error(`Persona intent was rejected (${outcome.code}): ${outcome.message}`));
    rt.logger.warn("persona_intent_rejected", {
      roomCode: room.record.code,
      matchId: move.matchId,
      seat,
      personaId,
      seq: move.seq,
      attempt,
      code: outcome.code,
      message: outcome.message,
    });
    if (attempt < 2) {
      sync(room);
      return false;
    }
    // Second engine refusal on the same seq: one safe legal move instead of
    // looping the same deterministic choice forever. Read the authoritative
    // session (rollback replaced it after a rejected storage write).
    const safeSession = room.session;
    if (
      safeSession === null ||
      safeSession.matchId !== move.matchId ||
      safeSession.seq !== move.seq
    ) {
      return false;
    }
    const safeIntent = chooseTimeoutIntent(safeSession.state, seat, safeSession.defs);
    if (safeIntent === null) {
      rt.logger.warn("persona_safe_move_unavailable", {
        roomCode: room.record.code,
        matchId: move.matchId,
        seat,
        personaId,
        seq: move.seq,
      });
      return false;
    }
    rt.logger.warn("persona_safe_move", {
      roomCode: room.record.code,
      matchId: move.matchId,
      seat,
      personaId,
      seq: move.seq,
      attempt,
      intentType: safeIntent.type,
    });
    const safeRequest: MoveRequest = {
      intentId: `persona-safe:${move.matchId}:${move.seq}:${seat}:${personaId}`,
      intent: safeIntent,
      safe: true,
    };
    let safeOutcome: ApplyIntentOutcome;
    try {
      safeOutcome = await applyIntentEnvelope(rt, room, seat, {
        intentId: safeRequest.intentId,
        expectedSeq: move.seq,
        intent: safeIntent,
      });
    } catch (error) {
      rt.onError(error);
      sync(room);
      return false;
    }
    return settleIntent(room, state, seat, personaId, move, safeRequest, safeOutcome, 0);
  }

  async function runMove(
    room: ActiveRoom,
    state: PersonaRoomState,
    seat: Seat,
    pending: PendingMove,
    search: SearchOutcome<IntentInput> | null,
    fallback: () => IntentInput | null,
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
    let ok = false;
    try {
      const intent = search === null ? fallback() : search.value;
      if (intent === null) {
        sync(room);
        return;
      }
      const move: MoveInfo = {
        matchId: pending.matchId,
        seq: pending.seq,
        optionCount: pending.optionCount,
        delayMs: pending.delayMs,
      };
      const request: MoveRequest = {
        intentId: `persona:${session.matchId}:${pending.seq}:${seat}:${persona.id}`,
        intent,
        safe: false,
      };
      const outcome = await applyIntentEnvelope(rt, room, seat, {
        intentId: request.intentId,
        expectedSeq: pending.seq,
        intent,
      });
      ok = await settleIntent(room, state, seat, persona.id, move, request, outcome, 0);
    } catch (error) {
      rt.onError(error);
      sync(room);
    } finally {
      const applyMs = Math.max(0, performance.now() - startedAt);
      const cpu = process.cpuUsage(cpuStartedAt);
      rt.onPersonaAction?.({
        roomCode: room.record.code,
        seat,
        personaId: persona.id,
        matchId: pending.matchId,
        seq: pending.seq,
        optionCount: pending.optionCount,
        delayMs: pending.delayMs,
        thinkMs: search?.busyMs ?? 0,
        blockMs: Math.max(applyMs, search?.maxSliceMs ?? 0),
        cpuMs: (cpu.user + cpu.system) / 1000,
        ok,
      });
    }
  }

  let tablesPaused = false;

  const isTable = (room: ActiveRoom): boolean =>
    SEATS.every((seat) => room.seats[seat]?.personaId !== undefined);

  /**
   * Para ou retoma as mesas persona x persona (#1356) quando a primeira
   * partida com pessoa começa ou a última acaba. Parar cancela a jogada
   * pendente; retomar a agenda de novo do mesmo estado.
   */
  /**
   * Entre os jogos de uma melhor de 3 (#1487) a persona confirma, com a troca
   * de sideboard medida para a Legend do oponente (#1514), depois da mesma
   * pausa de gente de um Rematch.
   */
  function scheduleSeriesReady(room: ActiveRoom, state: PersonaRoomState): void {
    const series = seriesOf(room);
    for (const seat of SEATS) {
      const persona = personaOfRoomSeat(room, seat);
      const between = series?.between;
      if (
        !rt.personaSettings.enabled ||
        persona === null ||
        !between ||
        between.ready[seat] === true
      ) {
        continue;
      }
      // Um agendamento de antes do jogo não vale para a próxima janela.
      const game = series!.games.length + 1;
      const key = `${series!.id}:${game}:${seat}`;
      if (state.seriesReady.has(key)) continue;
      const handle = rt.schedule(
        () => {
          void rt
            .enqueueRoom(room, async () => {
              state.seriesReady.delete(key);
              if (rt.roomsByCode.get(room.record.code) !== room) return;
              if (seriesOf(room)?.between === null) return;
              const swaps = sideboardSwaps(room, seat);
              const result = await readySeriesSeat(rt, room, seat, { game, swaps: [...swaps] });
              if (!result.ok && result.code === "storage_error") {
                rt.onError(new Error(`Persona could not ready for game ${game}`));
              }
              if (result.ok && swaps.length > 0) {
                rt.logger.info("persona_sideboard", {
                  roomCode: room.record.code,
                  seat,
                  personaId: persona.id,
                  game,
                  swaps: swaps.length,
                });
              }
            })
            .catch((error: unknown) => rt.onError(error));
        },
        personaRematchDelayMs(persona, rt.personaSettings.turnTimeScale),
      );
      state.seriesReady.set(key, handle);
    }
  }

  /** Nenhuma troca depois de um empate, que não abre o sideboard. */
  function sideboardSwaps(room: ActiveRoom, seat: Seat): readonly SideboardSwap[] {
    const series = seriesOf(room);
    if (!series?.between?.sideboarding) return [];
    return personaSideboardSwaps({
      registered: series.decks[seat].list,
      current: series.lists[seat],
      opponentLegend: series.decks[seat === "p1" ? "p2" : "p1"].list.legend,
    });
  }

  const clearSeriesReady = (state: PersonaRoomState): void => {
    for (const handle of state.seriesReady.values()) handle.cancel();
    state.seriesReady.clear();
  };

  function syncPause(): void {
    const paused = rt.personaTablesPaused();
    if (paused === tablesPaused) return;
    tablesPaused = paused;
    rt.logger.info(paused ? "persona_tables_paused" : "persona_tables_resumed", {});
    for (const room of rt.roomsByCode.values()) if (isTable(room)) sync(room);
  }

  function sync(room: ActiveRoom): void {
    // Sala já descartada: recriar o estado dela faria a persona jogar numa sala
    // que não existe mais.
    if (rt.roomsByCode.get(room.record.code) !== room) return;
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
    if (isTable(room) && rt.personaTablesPaused()) {
      clearMoves(state);
      return;
    }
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
      const retry = state.retries.get(seat);
      if (retry !== undefined) {
        if (retry.matchId === matchId && retry.seq === seq) continue;
        clearRetry(state, seat);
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
        scale:
          rt.personaSettings.turnTimeScale *
          (isTable(room) ? rt.personaSettings.tableTimeScale : 1),
        matchId,
        seq,
        continuesTurn,
      });
      const input = buildPersonaInput(session.state, seat, session.defs, persona, {
        matchId,
        legal,
      });
      // A busca começa já (em fatias, uma por vez); o tempo de gente corre
      // junto e a jogada só entra quando ele vence.
      // Contra pessoa (#1501) joga sem erro e não desiste; vale em todo jogo de uma série.
      const againstPerson = !isTable(room);
      const brain = brainFor(room, state, seat, persona, againstPerson);
      const flag = { cancelled: false };
      let dropped: SearchDrop | undefined;
      const search = rt.personaSearch.run(
        () => searchPersonaIntent(input, persona, matchId, brain, againstPerson),
        () => flag.cancelled,
        {
          urgent: SEATS.some(
            (other) => room.seats[other] !== undefined && !personaSeats.includes(other),
          ),
          deadlineMs: searchDeadlineMs(againstPerson),
          heavy: brain.heavy === true,
          onDrop: (reason) => {
            dropped = reason;
          },
        },
      );
      search.catch(() => {});
      const next: PendingMove = {
        matchId,
        seq,
        delayMs,
        optionCount,
        get cancelled() {
          return flag.cancelled;
        },
        set cancelled(value: boolean) {
          flag.cancelled = value;
        },
        handle: rt.schedule(() => {
          const apply = (outcome: SearchOutcome<IntentInput> | null): Promise<void> =>
            rt.enqueueRoom(room, async () => {
              if (state.moves.get(seat) !== next) return;
              state.moves.delete(seat);
              if (outcome === null) {
                const late = dropped !== "busy" && dropped !== "stalled";
                rt.logger.info(late ? "persona_search_deadline" : "persona_search_dropped", {
                  roomCode: room.record.code,
                  matchId,
                  seat,
                  seq,
                  personaId: persona.id,
                  ...(late ? {} : { reason: dropped }),
                });
              }
              await runMove(room, state, seat, next, outcome, () => {
                // A busca falhou ou estourou o prazo: a heurística joga.
                const context = seatContext(room, seat, persona, againstPerson);
                const fallback = openPersonaBrain(heuristicPersonaPlayer, persona, context);
                return drainSearch(
                  searchPersonaIntent(input, persona, matchId, fallback, againstPerson),
                );
              });
            });
          rt.trackBackground(
            search.then(apply, (error: unknown) => {
              rt.onError(error);
              return apply(null);
            }),
          );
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
      clearSeriesReady(state);
      clearRejections(state);
      state.brains.clear();
      state.loggedMatchId = null;
      syncPause();
      sync(room);
    },
    onMatchFinished(room) {
      const state = stateOf(room);
      clearMoves(state);
      clearRematches(state);
      syncPause();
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
      syncPause();
      sync(room);
      // Um restart entre jogos perde o agendamento da confirmação (#1514).
      scheduleSeriesReady(room, stateOf(room));
    },
    onSeatConnected(room) {
      syncPause();
      sync(room);
    },
    onSeatDisconnected(room) {
      // Presença de persona não depende de socket; mantém o ritmo.
      syncPause();
      sync(room);
    },
    onRematchBroadcast(room) {
      scheduleRematch(room, stateOf(room));
    },
    onSeriesChanged(room) {
      scheduleSeriesReady(room, stateOf(room));
    },
    onServerStopped() {
      for (const room of rt.roomsByCode.values()) {
        const state = states.get(room);
        if (state === undefined) continue;
        clearMoves(state);
        clearSeriesReady(state);
      }
    },
    onRoomDiscarded(room) {
      syncPause();
      const state = states.get(room);
      if (state === undefined) return;
      clearMoves(state);
      clearRematches(state);
      clearSeriesReady(state);
      clearRejections(state);
      state.brains.clear();
      states.delete(room);
    },
  };
}
