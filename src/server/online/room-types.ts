/**
 * Tipos compartilhados do servidor online (F7): sala ativa, conexão de
 * socket, opções do `RoomManager` e relógio injetável das extensões.
 */

import type { DeckIssue } from "@/lib/sim/cards";
import type { CardDefinitionMap, Seat } from "@/lib/sim/engine";
import type { AccessTokenVerifier } from "./identity";
import type { PersonaMatchProfile, PersonaPlayer, PersonaSettings } from "./personas";
import type { SearchQueue } from "./search-queue";
import type { OnlineLogger } from "./log";
import type {
  ApplySideboard,
  GetSavedDeck,
  MatchSession,
  OnlineStore,
  RankedResultView,
  RematchView,
  ResolvedDeck,
  RoomRecord,
  ServerMessage,
} from "@/lib/sim/online";

/** One connected client socket as the manager sees it. */
export interface RoomConnection {
  readonly id: string;
  /** Conta verificada no handshake (#1003/#1008); ausente para guest. */
  accountId?: string;
  /** Nome público verificado da conta (fallback de assento quando o cliente omite o nome). */
  displayName?: string;
  /** Gate beta (#1209): false bloqueia Ranked; ausente em testes/conexões pré-autenticadas. */
  accountBeta?: boolean;
  /** The socket was opened with `?series=1`: it understands best of 3 (#1487). */
  series?: boolean;
  send(message: ServerMessage): void;
  close(code?: number, reason?: string): void;
}

export interface RoomScheduleHandle {
  cancel(): void;
}

/** Injectable timer used by the room extensions (tests pass fake timers). */
export type RoomScheduler = (callback: () => void, ms: number) => RoomScheduleHandle;

export interface RoomManagerOptions {
  readonly store?: OnlineStore;
  /** Best of 3 (#1487): sideboarding window between games (default 180 s). */
  readonly seriesSideboardMs?: number;
  /** Best of 3 (#1487): applies the swaps between games (#1486). */
  readonly applySideboard?: ApplySideboard;
  readonly now?: () => number;
  readonly newToken?: () => string;
  readonly newCode?: () => string;
  readonly newMatchId?: () => string;
  readonly onError?: (error: unknown) => void;
  /** Logger estruturado das extensões (default no-op em testes). */
  readonly logger?: OnlineLogger;
  /** Periodic expired-room sweep in ms (default 10 s; 0 disables the timer). */
  readonly sweepIntervalMs?: number;
  /** Active room TTL used when a rematch starts (default 24 h). */
  readonly roomTtlMs?: number;
  /** Short TTL after a match finishes (default 30 s). */
  readonly finishedRoomTtlMs?: number;
  /** Short TTL after a playing room is abandoned by `leave` or disconnect (default 30 s). */
  readonly abandonedRoomTtlMs?: number;
  /** Saved-deck lookup; absent when no database is configured. */
  readonly getSavedDeck?: GetSavedDeck;
  /** Verifica o access token opcional do handshake (#1003/#1008); ausente = sem contas. */
  readonly verifyAccessToken?: AccessTokenVerifier;
  /** Action deadline per connected seat in ms (used by the I6a extension). */
  readonly actionTimeoutMs?: number;
  /** Disconnect grace in ms before the absent seat concedes (I6b extension). */
  readonly disconnectGraceMs?: number;
  /** Timer factory for the room extensions (default `setTimeout`). */
  readonly schedule?: RoomScheduler;
  /** Persona simulation settings (#1315/#1317); disabled by default. */
  readonly persona?: Partial<PersonaSettings>;
  /** Pluggable persona move chooser (#1317/#1329); default turn planner. */
  readonly personaPlayer?: PersonaPlayer;
  /** Persona search queue (default: the single queue of the process). */
  readonly personaSearch?: SearchQueue;
  /** Optional observer for persona move timings (benchmarks/tests, #1315). */
  readonly onPersonaAction?: (sample: PersonaActionSample) => void;
}

export interface SeatRuntime {
  readonly name: string;
  readonly tokenHash: string;
  /** Conta verificada associada ao assento (runtime; persistida em ranked). */
  readonly accountId?: string;
  /** Marca interna de persona (#1315); nunca vai para a view/protocolo. */
  readonly personaId?: string;
  /** Versão, pesos e erro da persona nesta partida (#1318); interno. */
  readonly personaProfile?: PersonaMatchProfile;
}

export type RoomStatus = "lobby" | "playing" | "finished" | "closed";

export interface ActiveRoom {
  record: RoomRecord;
  seats: Partial<Record<Seat, SeatRuntime>>;
  conns: Partial<Record<Seat, RoomConnection>>;
  ready: Partial<Record<Seat, boolean>>;
  resolvedDecks: Partial<Record<Seat, ResolvedDeck>>;
  invalidDecks: Partial<Record<Seat, { message: string; issues: readonly DeckIssue[] }>>;
  seed: number | undefined;
  status: RoomStatus;
  session: MatchSession | null;
  sentDefs: Partial<Record<Seat, CardDefinitionMap>>;
  rematch: RematchView;
  /** Whether the finished match's `match_history` row is committed (#1117). */
  historyAvailable?: boolean;
  /** true quando a sala veio do store (reidratada), não criada neste processo. */
  rehydrated?: boolean;
  /** Finish instant captured once per match and shared by ranked/stats (#1116). */
  finishedAt?: number;
  /** Ranked Matchmaking ratings per seat for the match-found screen (#1164). */
  ratings?: Partial<Record<Seat, number>>;
  /** Own Ranked rating change per seat after the match finished (#1177). */
  rankedResults?: Partial<Record<Seat, RankedResultView>>;
  /** Rating update failure for the finished ranked match (#1177). */
  rankedResultError?: string;
}

export interface PersonaActionSample {
  readonly roomCode: string;
  readonly seat: Seat;
  readonly personaId: string;
  readonly matchId: string;
  readonly seq: number;
  readonly optionCount: number;
  readonly delayMs: number;
  /** Time the persona's search kept the CPU, summed over its slices (#1318). */
  readonly thinkMs: number;
  /** Longest synchronous stretch of the move: a search slice or the apply. */
  readonly blockMs: number;
  /** Process CPU time during the apply (benchmarks). */
  readonly cpuMs: number;
  readonly ok: boolean;
}

export interface ClientBinding {
  readonly room: ActiveRoom;
  readonly seat: Seat;
}
