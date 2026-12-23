/**
 * Sessão do modo online no cliente: token do assento em localStorage por sala
 * (persiste entre abas/fechar a aba; nunca em URL/log), nome escolhido no hub
 * e a URL do WebSocket.
 */

import type { Seat } from "@/lib/sim/engine";
import { MAX_NAME_LENGTH } from "@/lib/sim/online";

export interface StoredOnlineSession {
  readonly token: string;
  readonly seat: Seat;
}

const ONLINE_PREFIX = "riftbound.online.";
const NAME_KEY = "riftbound.online.name";

/** Nome escolhido no hub, escopado por conta para não vazar na troca de sessão (#1243). */
export function onlineNameKey(accountId?: string): string {
  return accountId === undefined ? NAME_KEY : `${NAME_KEY}.${accountId}`;
}

export function onlineSessionKey(code: string): string {
  return `riftbound.online.session.${code}`;
}

export function readOnlineSession(code: string): StoredOnlineSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(onlineSessionKey(code));
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const { token, seat } = parsed as { token?: unknown; seat?: unknown };
    if (typeof token !== "string" || (seat !== "p1" && seat !== "p2")) return null;
    return { token, seat };
  } catch {
    return null;
  }
}

export function writeOnlineSession(code: string, token: string, seat: Seat): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(onlineSessionKey(code), JSON.stringify({ token, seat }));
  } catch {
    // Storage blocked: the connection still works for this tab.
  }
}

export function clearOnlineSession(code: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(onlineSessionKey(code));
    window.localStorage.removeItem(matchOriginKey(code));
    window.localStorage.removeItem(matchFoundSeenKey(code));
  } catch {
    // ignore
  }
  try {
    window.sessionStorage.removeItem(onlineSessionKey(code));
  } catch {
    // ignore
  }
}

/**
 * Clears every online key (display name, per-room seat tokens, match origin/flags and the
 * requeue request) from both storages. Used on account sign out so the next account does not
 * inherit online residues from the previous one.
 */
export function clearOnlineAccountData(): void {
  if (typeof window === "undefined") return;
  let local: Storage | null = null;
  let session: Storage | null = null;
  try {
    local = window.localStorage;
  } catch {
    // Storage blocked.
  }
  try {
    session = window.sessionStorage;
  } catch {
    // Storage blocked.
  }
  for (const store of [local, session]) {
    if (!store) continue;
    try {
      const keys: string[] = [];
      for (let index = 0; index < store.length; index += 1) {
        const key = store.key(index);
        if (key !== null && key.startsWith(ONLINE_PREFIX)) keys.push(key);
      }
      for (const key of keys) store.removeItem(key);
    } catch {
      // Storage blocked: nothing to clear.
    }
  }
}

/** Normaliza um nome de assento vindo da conta (trim + limite do protocolo). */
export function normalizeOnlineName(name: string | undefined): string | undefined {
  const trimmed = name?.trim();
  if (trimmed === undefined || trimmed === "") return undefined;
  return trimmed.slice(0, MAX_NAME_LENGTH);
}

export function readOnlineName(accountId?: string): string | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const name = window.sessionStorage.getItem(onlineNameKey(accountId));
    return name !== null && name.trim() !== "" ? name : undefined;
  } catch {
    return undefined;
  }
}

export function writeOnlineName(name: string, accountId?: string): void {
  if (typeof window === "undefined") return;
  try {
    const key = onlineNameKey(accountId);
    const trimmed = name.trim();
    if (trimmed === "") window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, trimmed);
    // Signed-in names are scoped by account; drop the legacy unscoped key from older builds.
    if (accountId !== undefined) window.sessionStorage.removeItem(NAME_KEY);
  } catch {
    // ignore
  }
}

/** The server accepts WebSocket upgrades on `/ws`; a bare origin gets that path. */
function withWsPath(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.pathname === "" || parsed.pathname === "/") parsed.pathname = "/ws";
    return parsed.toString().replace(/\/$/, "");
  } catch {
    return url;
  }
}

type WindowWithOnlineWsOverride = Window & { __RIFTBOUND_ONLINE_WS_URL__?: unknown };

type WindowWithOnlineAuthOverride = Window & { __RIFTBOUND_ONLINE_AUTH_TOKEN__?: unknown };

/**
 * Access token do handshake WS: a página protegida passa o token da sessão
 * Supabase (lido no servidor) como `fallback`; harrenses E2E podem sobrescrever
 * via `__RIFTBOUND_ONLINE_AUTH_TOKEN__` (nunca persistido).
 */
export function readOnlineAuthToken(fallback?: string): string | undefined {
  if (typeof window !== "undefined") {
    const override = (window as WindowWithOnlineAuthOverride).__RIFTBOUND_ONLINE_AUTH_TOKEN__;
    if (typeof override === "string" && override.trim() !== "") return override.trim();
  }
  const token = fallback?.trim();
  return token === undefined || token === "" ? undefined : token;
}

/**
 * Runtime override injected by flow/E2E harnesses (before page scripts) so a built app can point at
 * a local online server on an alternative port; `NEXT_PUBLIC_ONLINE_WS_URL` is build-time only.
 */
function runtimeOnlineWsUrl(): string | undefined {
  if (typeof window === "undefined") return undefined;
  const override = (window as WindowWithOnlineWsOverride).__RIFTBOUND_ONLINE_WS_URL__;
  return typeof override === "string" && override.trim() !== "" ? override.trim() : undefined;
}

/**
 * Runtime override when present, else `NEXT_PUBLIC_ONLINE_WS_URL`, else ws(s)://<host>:3001/ws for
 * local play.
 */
export function onlineWsUrl(): string {
  const runtime = runtimeOnlineWsUrl();
  if (runtime !== undefined) return withWsPath(runtime);
  const configured = process.env.NEXT_PUBLIC_ONLINE_WS_URL;
  if (configured !== undefined && configured !== "") return withWsPath(configured);
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.hostname}:3001/ws`;
}

export const ONLINE_ROOM_CODE = /^[A-Z2-9]{4,16}$/;

/** HTTP origin of the online server (for `/ranked/me` and other REST reads). */
export function onlineHttpUrl(): string {
  try {
    const parsed = new URL(onlineWsUrl());
    const protocol = parsed.protocol === "wss:" ? "https:" : "http:";
    return `${protocol}//${parsed.host}`;
  } catch {
    return "http://localhost:3001";
  }
}

/** Where the current room was paired (queue matches can return to the queue). */
export interface OnlineMatchOrigin {
  readonly kind: "queue";
  readonly mode: "casual" | "ranked";
  readonly deckKey?: string;
  readonly ratings?: Partial<Record<"p1" | "p2", number>>;
}

export interface OnlineRequeueRequest {
  readonly mode: "casual" | "ranked";
  readonly deckKey?: string;
  /** Quem saiu antes do começo, para o aviso da mesa (#1302). */
  readonly opponentName?: string;
}

const ORIGIN_PREFIX = "riftbound.online.matchOrigin.";
const SEEN_PREFIX = "riftbound.online.matchFoundSeen.";
const REQUEUE_KEY = "riftbound.online.requeue";

export function matchOriginKey(code: string): string {
  return `${ORIGIN_PREFIX}${code}`;
}

export function matchFoundSeenKey(code: string): string {
  return `${SEEN_PREFIX}${code}`;
}

export function writeMatchOrigin(code: string, origin: OnlineMatchOrigin): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(matchOriginKey(code), JSON.stringify(origin));
  } catch {
    // Storage blocked: the room still works, just without queue return.
  }
}

export function readMatchOrigin(code: string): OnlineMatchOrigin | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(matchOriginKey(code));
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const { kind, mode, deckKey, ratings } = parsed as {
      kind?: unknown;
      mode?: unknown;
      deckKey?: unknown;
      ratings?: unknown;
    };
    if (kind !== "queue" || (mode !== "casual" && mode !== "ranked")) return null;
    let cleanRatings: Partial<Record<"p1" | "p2", number>> | undefined;
    if (typeof ratings === "object" && ratings !== null) {
      const raw = ratings as { p1?: unknown; p2?: unknown };
      const p1 = typeof raw.p1 === "number" && Number.isFinite(raw.p1) ? raw.p1 : undefined;
      const p2 = typeof raw.p2 === "number" && Number.isFinite(raw.p2) ? raw.p2 : undefined;
      if (p1 !== undefined || p2 !== undefined) {
        cleanRatings = {
          ...(p1 === undefined ? {} : { p1 }),
          ...(p2 === undefined ? {} : { p2 }),
        };
      }
    }
    return {
      kind,
      mode,
      ...(typeof deckKey === "string" && deckKey !== "" ? { deckKey } : {}),
      ...(cleanRatings === undefined ? {} : { ratings: cleanRatings }),
    };
  } catch {
    return null;
  }
}

export function clearMatchOrigin(code: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(matchOriginKey(code));
  } catch {
    // ignore
  }
}

export function hasSeenMatchFound(code: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(matchFoundSeenKey(code)) === "1";
  } catch {
    return false;
  }
}

export function markMatchFoundSeen(code: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(matchFoundSeenKey(code), "1");
  } catch {
    // ignore
  }
}

export function clearMatchFoundSeen(code: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(matchFoundSeenKey(code));
  } catch {
    // ignore
  }
}

export function writeRequeueRequest(request: OnlineRequeueRequest): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(REQUEUE_KEY, JSON.stringify(request));
  } catch {
    // Storage blocked: the hub still shows the opponent-left notice.
  }
}

/** Reads and removes the pending requeue request; invalid payloads are discarded. */
export function takeRequeueRequest(): OnlineRequeueRequest | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(REQUEUE_KEY);
    if (raw === null) return null;
    window.sessionStorage.removeItem(REQUEUE_KEY);
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const { mode, deckKey, opponentName } = parsed as {
      mode?: unknown;
      deckKey?: unknown;
      opponentName?: unknown;
    };
    if (mode !== "casual" && mode !== "ranked") return null;
    return {
      mode,
      ...(typeof deckKey === "string" && deckKey !== "" ? { deckKey } : {}),
      ...(typeof opponentName === "string" && opponentName !== "" ? { opponentName } : {}),
    };
  } catch {
    try {
      window.sessionStorage.removeItem(REQUEUE_KEY);
    } catch {
      // ignore
    }
    return null;
  }
}

const ROOM_REQUEST_KEY = "riftbound.online.createRoom";

/** "Create a room" pedido no `/play`: o hub cria a sala ao chegar (#1301). */
export interface OnlineRoomRequest {
  readonly deckKey: string;
  /** "Both players can undo". */
  readonly undo: boolean;
}

export function writeRoomRequest(request: OnlineRoomRequest): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(ROOM_REQUEST_KEY, JSON.stringify(request));
  } catch {
    // Storage blocked: the hub opens without creating a room.
  }
}

/** Reads and removes the pending room request; invalid payloads are discarded. */
export function takeRoomRequest(): OnlineRoomRequest | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(ROOM_REQUEST_KEY);
    if (raw === null) return null;
    window.sessionStorage.removeItem(ROOM_REQUEST_KEY);
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const { deckKey, undo } = parsed as { deckKey?: unknown; undo?: unknown };
    if (typeof deckKey !== "string" || deckKey === "") return null;
    return { deckKey, undo: undo === true };
  } catch {
    return null;
  }
}

const PENDING_KEY = "riftbound.online.pendingMatch";
const PENDING_TTL_MS = 60_000;

/**
 * A partida encontrada na mesa e ainda não aberta (#1302): recarregar o `/play`
 * nessa janela leva à sala em vez de perder a partida.
 */
export function writePendingMatch(code: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(PENDING_KEY, JSON.stringify({ code, at: Date.now() }));
  } catch {
    // Storage blocked: the room is still reachable by its URL.
  }
}

export function clearPendingMatch(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(PENDING_KEY);
  } catch {
    // ignore
  }
}

/** Reads and removes the pending match; `null` when old or without a seat token. */
export function takePendingMatch(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(PENDING_KEY);
    if (raw === null) return null;
    window.sessionStorage.removeItem(PENDING_KEY);
    const { code, at } = JSON.parse(raw) as { code?: unknown; at?: unknown };
    if (typeof code !== "string" || typeof at !== "number") return null;
    if (Date.now() - at > PENDING_TTL_MS || readOnlineSession(code) === null) return null;
    return code;
  } catch {
    return null;
  }
}
