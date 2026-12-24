/**
 * A busca de partida na mesa do Play (#1302), sem React: conectando,
 * procurando, sem conexão, partida encontrada e os avisos. O tempo entra nos
 * eventos (`now`, em ms); quem chama lê o relógio.
 */

import type { Seat } from "@/lib/sim/engine";
import type { MatchMode } from "@/lib/sim/online";

/** Sem ninguém depois disto, a mesa oferece o bot. */
export const QUIET_SECONDS = 60;
/** Contagem da partida encontrada. */
export const ENTER_SECONDS = 5;
/** Tempo tentando reconectar antes de dar o servidor como fora do ar. */
export const RECONNECT_LIMIT_MS = 30_000;
/** Esperas entre as tentativas de reconexão; a última se repete. */
export const RECONNECT_BACKOFF_MS = [1_000, 2_000, 4_000, 8_000] as const;

export type SearchNotice =
  | { readonly kind: "noserver" }
  | { readonly kind: "rate" }
  | { readonly kind: "newver" }
  | { readonly kind: "server"; readonly message: string }
  | { readonly kind: "left"; readonly name?: string }
  | { readonly kind: "room-closed" }
  | { readonly kind: "opponent-left" };

export interface FoundOpponent {
  readonly name: string;
  readonly legend?: string;
  readonly points?: number;
}

export type Search =
  | {
      readonly phase: "idle";
      readonly notice: SearchNotice | null;
      /** A busca acabou de ser cancelada (só para o leitor de tela). */
      readonly cancelled?: boolean;
    }
  | {
      readonly phase: "searching";
      readonly mode: MatchMode;
      /** Melhor de 3 (#1488); ausente é um jogo. */
      readonly bestOf?: 3;
      readonly deckKey: string;
      /** `false` até o servidor confirmar o lugar na fila. */
      readonly joined: boolean;
      readonly paused: boolean;
      /** Tempo de fila já contado antes de `since`. */
      readonly bankedMs: number;
      readonly since: number | null;
      readonly rating?: number;
      readonly cancelling: boolean;
      readonly notice: SearchNotice | null;
    }
  | {
      readonly phase: "found";
      readonly mode: MatchMode;
      readonly bestOf?: 3;
      readonly deckKey: string;
      readonly roomCode: string;
      readonly seat: Seat;
      readonly opponent: FoundOpponent;
      readonly connected: boolean;
      /** Fim da contagem; `null` enquanto ela está parada. */
      readonly deadline: number | null;
      readonly leftMs: number;
    };

export type SearchEvent =
  | {
      readonly type: "start";
      readonly mode: MatchMode;
      readonly bestOf?: 3;
      readonly deckKey: string;
      /** Quem saiu antes do começo, quando a busca recomeça sozinha. */
      readonly left?: string | null;
    }
  | { readonly type: "waiting"; readonly now: number; readonly rating?: number }
  | { readonly type: "dropped"; readonly now: number }
  | { readonly type: "cancelling" }
  | { readonly type: "cancelled" }
  | { readonly type: "failed"; readonly code: string; readonly message?: string }
  | {
      readonly type: "found";
      readonly now: number;
      readonly roomCode: string;
      readonly seat: Seat;
      readonly opponent: FoundOpponent;
    }
  | { readonly type: "presence"; readonly connected: boolean; readonly now: number }
  | { readonly type: "notice"; readonly notice: SearchNotice }
  | { readonly type: "dismiss" };

export const IDLE: Search = { phase: "idle", notice: null };

export function failureNotice(code: string, message?: string): SearchNotice {
  if (code === "network") return { kind: "noserver" };
  if (code === "rate_limited") return { kind: "rate" };
  if (code === "unsupported_version") return { kind: "newver" };
  return { kind: "server", message: message ?? "Could not start the search." };
}

export function searchReducer(state: Search, event: SearchEvent): Search {
  switch (event.type) {
    case "start":
      return {
        phase: "searching",
        mode: event.mode,
        ...(event.bestOf === undefined ? {} : { bestOf: event.bestOf }),
        deckKey: event.deckKey,
        joined: false,
        paused: false,
        bankedMs: 0,
        since: null,
        cancelling: false,
        notice:
          event.left === undefined
            ? null
            : { kind: "left", ...(event.left === null ? {} : { name: event.left }) },
      };
    case "waiting":
      if (state.phase !== "searching") return state;
      return {
        ...state,
        joined: true,
        paused: false,
        since: state.paused || state.since === null ? event.now : state.since,
        ...(event.rating === undefined ? {} : { rating: event.rating }),
      };
    case "dropped":
      if (state.phase !== "searching" || state.paused) return state;
      return {
        ...state,
        paused: true,
        cancelling: false,
        bankedMs: state.bankedMs + (state.since === null ? 0 : event.now - state.since),
        since: null,
      };
    case "cancelling":
      return state.phase === "searching" ? { ...state, cancelling: true } : state;
    case "cancelled":
      return { phase: "idle", notice: null, cancelled: true };
    case "failed":
      return { phase: "idle", notice: failureNotice(event.code, event.message) };
    case "found":
      if (state.phase !== "searching") return state;
      return {
        phase: "found",
        mode: state.mode,
        ...(state.bestOf === undefined ? {} : { bestOf: state.bestOf }),
        deckKey: state.deckKey,
        roomCode: event.roomCode,
        seat: event.seat,
        opponent: event.opponent,
        connected: true,
        deadline: event.now + ENTER_SECONDS * 1_000,
        leftMs: ENTER_SECONDS * 1_000,
      };
    case "presence": {
      if (state.phase !== "found" || state.connected === event.connected) return state;
      if (event.connected) {
        return { ...state, connected: true, deadline: event.now + state.leftMs };
      }
      const leftMs = Math.max(0, (state.deadline ?? event.now) - event.now);
      return { ...state, connected: false, deadline: null, leftMs };
    }
    case "notice":
      return { phase: "idle", notice: event.notice };
    case "dismiss":
      if (state.phase === "found") return state;
      return { ...state, notice: null };
  }
}

export function elapsedSeconds(state: Search, now: number): number {
  if (state.phase !== "searching") return 0;
  const running = state.since === null ? 0 : now - state.since;
  return Math.max(0, Math.floor((state.bankedMs + running) / 1_000));
}

export function isQuiet(state: Search, now: number): boolean {
  return (
    state.phase === "searching" && !state.paused && elapsedSeconds(state, now) >= QUIET_SECONDS
  );
}

export function remainingSeconds(state: Search, now: number): number {
  if (state.phase !== "found") return 0;
  const left = state.deadline === null ? state.leftMs : state.deadline - now;
  return Math.max(0, Math.ceil(left / 1_000));
}

export function formatElapsed(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
