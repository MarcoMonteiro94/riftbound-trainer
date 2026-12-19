/**
 * Sessão do modo online no cliente: token do assento em localStorage por sala
 * (persiste entre abas/fechar a aba; nunca em URL/log), nome escolhido no hub
 * e a URL do WebSocket.
 */

import type { Seat } from "@/lib/sim/engine";

export interface StoredOnlineSession {
  readonly token: string;
  readonly seat: Seat;
}

const NAME_KEY = "riftbound.online.name";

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
  } catch {
    // ignore
  }
  try {
    window.sessionStorage.removeItem(onlineSessionKey(code));
  } catch {
    // ignore
  }
}

export function readOnlineName(): string | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const name = window.sessionStorage.getItem(NAME_KEY);
    return name !== null && name.trim() !== "" ? name : undefined;
  } catch {
    return undefined;
  }
}

export function writeOnlineName(name: string): void {
  if (typeof window === "undefined") return;
  try {
    const trimmed = name.trim();
    if (trimmed === "") window.sessionStorage.removeItem(NAME_KEY);
    else window.sessionStorage.setItem(NAME_KEY, trimmed);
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

/** `NEXT_PUBLIC_ONLINE_WS_URL` when defined, else ws(s)://<host>:3001/ws for local play. */
export function onlineWsUrl(): string {
  const configured = process.env.NEXT_PUBLIC_ONLINE_WS_URL;
  if (configured !== undefined && configured !== "") return withWsPath(configured);
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.hostname}:3001/ws`;
}

export const ONLINE_ROOM_CODE = /^[A-Z2-9]{4,16}$/;
