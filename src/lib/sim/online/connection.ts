/**
 * Cliente WebSocket do online (F7 I2, seção 5.4 de docs/online-architecture.md).
 *
 * Sem React: abre o socket, envia `hello` a cada conexão (create/join/resume/
 * spectate), reconecta com backoff em queda inesperada, manda `ping` e ignora
 * `welcome`/`matchStart`/`state` com `seq <= currentSeq`. Close `4001`
 * (`replaced`) não reconecta e não existe fila offline (`send` devolve false).
 */

import {
  PROTOCOL_VERSION,
  parseServerMessage,
  type ClientMessage,
  type ServerMessage,
} from "./protocol";

export type ConnectionStatus = "connecting" | "connected" | "reconnecting" | "closed";

export interface ConnectionStatusInfo {
  readonly code?: number;
  readonly reason?: string;
}

export interface OnlineConnectionHandlers {
  onMessage(message: ServerMessage): void;
  onStatus(status: ConnectionStatus, info?: ConnectionStatusInfo): void;
}

export interface OnlineConnection {
  readonly status: ConnectionStatus;
  send(message: ClientMessage): boolean;
  close(code?: number, reason?: string): void;
  dispose(): void;
}

/** Minimal WebSocket surface used by the client (the browser's or a fake in tests). */
export interface WebSocketLike {
  readonly readyState: number;
  onopen: ((event: unknown) => void) | null;
  onclose: ((event: { readonly code?: number; readonly reason?: string }) => void) | null;
  onmessage: ((event: { readonly data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export type WebSocketFactory = new (url: string) => WebSocketLike;

export interface OnlineConnectionOptions {
  readonly url: string;
  readonly handlers: OnlineConnectionHandlers;
  readonly WebSocketImpl?: WebSocketFactory;
  /** Reconnect delays in ms (default `[250, 500, 1000, 2000, 4000]`). */
  readonly backoff?: readonly number[];
  /** Rebuilt on every (re)connect so a resume always carries the current token. */
  readonly hello: () => Extract<ClientMessage, { type: "hello" }>;
  readonly now?: () => number;
  /** Jitter source in [0, 1) (default `Math.random`). */
  readonly random?: () => number;
  /** Client protocol ping interval in ms (default 15 s; `0` disables). */
  readonly pingIntervalMs?: number;
  /** How long to wait for a pong before treating the socket as dead (default 10 s; `0` disables). */
  readonly heartbeatTimeoutMs?: number;
  /** Max reconnect attempts before giving up (`Infinity` by default). */
  readonly maxAttempts?: number;
}

const DEFAULT_BACKOFF = [250, 500, 1000, 2000, 4000] as const;
const DEFAULT_HEARTBEAT_TIMEOUT_MS = 10_000;
const OPEN = 1;
const REPLACED_CLOSE_CODE = 4001;

interface SeqState {
  matchId: string | null;
  seq: number;
}

function messageSeq(message: ServerMessage, state: SeqState): boolean {
  switch (message.type) {
    case "welcome": {
      if (message.snapshot === undefined) {
        state.matchId = null;
        state.seq = 0;
        return true;
      }
      // A rehydration welcome at the same seq is not a stale state frame: it
      // carries current room/rematch/presence fields the client could have
      // missed while disconnected (#1242).
      return acceptSnapshot(message.snapshot.matchId, message.snapshot.seq, state, {
        allowEqual: true,
      });
    }
    case "matchStart":
      return acceptSnapshot(message.snapshot.matchId, message.snapshot.seq, state);
    case "state":
      return acceptSnapshot(message.matchId, message.seq, state);
    case "stateSync":
      return acceptSnapshot(message.snapshot.matchId, message.snapshot.seq, state);
    default:
      return true;
  }
}

function acceptSnapshot(
  matchId: string,
  seq: number,
  state: SeqState,
  options: { readonly allowEqual?: boolean } = {},
): boolean {
  if (state.matchId !== matchId) {
    state.matchId = matchId;
    state.seq = seq;
    return true;
  }
  if (options.allowEqual === true ? seq < state.seq : seq <= state.seq) return false;
  state.seq = seq;
  return true;
}

export function connectOnline(options: OnlineConnectionOptions): OnlineConnection {
  const backoff =
    options.backoff !== undefined && options.backoff.length > 0 ? options.backoff : DEFAULT_BACKOFF;
  const random = options.random ?? (() => Math.random());
  const maxAttempts = options.maxAttempts ?? Number.POSITIVE_INFINITY;
  const pingIntervalMs = options.pingIntervalMs ?? 15_000;
  const heartbeatTimeoutMs = options.heartbeatTimeoutMs ?? DEFAULT_HEARTBEAT_TIMEOUT_MS;
  const Impl =
    options.WebSocketImpl ?? (globalThis.WebSocket as unknown as WebSocketFactory | undefined);
  if (Impl === undefined) throw new Error("WebSocket is not available in this environment");

  let status: ConnectionStatus = "connecting";
  let socket: WebSocketLike | null = null;
  let disposed = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let pingTimer: ReturnType<typeof setInterval> | null = null;
  let pongTimer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;
  let nonce = 1;
  const seqState: SeqState = { matchId: null, seq: 0 };

  const setStatus = (next: ConnectionStatus, info?: ConnectionStatusInfo): void => {
    if (status === next) return;
    status = next;
    options.handlers.onStatus(next, info);
  };

  const clearTimers = (): void => {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (pingTimer !== null) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
    if (pongTimer !== null) {
      clearTimeout(pongTimer);
      pongTimer = null;
    }
  };

  const clearHeartbeat = (): void => {
    if (pongTimer !== null) {
      clearTimeout(pongTimer);
      pongTimer = null;
    }
  };

  const sendOnSocket = (current: WebSocketLike, message: ClientMessage): boolean => {
    if (current.readyState !== OPEN) return false;
    try {
      current.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  };

  const scheduleReconnect = (info: ConnectionStatusInfo): void => {
    if (disposed || reconnectTimer !== null) return;
    if (attempt >= maxAttempts) {
      setStatus("closed", info);
      return;
    }
    const base = backoff[Math.min(attempt, backoff.length - 1)]!;
    attempt += 1;
    const delay = Math.max(0, Math.round(base * (0.5 + 0.5 * random())));
    setStatus("reconnecting", info);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      open();
    }, delay);
  };

  const detach = (current: WebSocketLike): void => {
    current.onopen = null;
    current.onclose = null;
    current.onmessage = null;
    current.onerror = null;
  };

  const open = (): void => {
    if (disposed) return;
    let current: WebSocketLike;
    try {
      current = new Impl(options.url);
    } catch {
      scheduleReconnect({});
      return;
    }
    socket = current;
    if (status === "reconnecting") {
      // keeps the reconnecting status until open
    } else {
      setStatus("connecting");
    }

    current.onopen = () => {
      if (disposed || socket !== current) return;
      attempt = 0;
      clearHeartbeat();
      if (pingTimer !== null) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
      setStatus("connected");
      sendOnSocket(current, options.hello());
      if (pingIntervalMs > 0) {
        pingTimer = setInterval(() => {
          if (socket !== current || status !== "connected") return;
          if (!sendOnSocket(current, { type: "ping", v: PROTOCOL_VERSION, nonce: nonce++ })) return;
          if (heartbeatTimeoutMs <= 0 || pongTimer !== null) return;
          pongTimer = setTimeout(() => {
            pongTimer = null;
            if (disposed || socket !== current || status !== "connected") return;
            detach(current);
            socket = null;
            if (pingTimer !== null) {
              clearInterval(pingTimer);
              pingTimer = null;
            }
            try {
              current.close(4000, "heartbeat timeout");
            } catch {
              // already closed
            }
            scheduleReconnect({ code: 4000, reason: "heartbeat timeout" });
          }, heartbeatTimeoutMs);
        }, pingIntervalMs);
      }
    };

    current.onmessage = (event) => {
      if (disposed || socket !== current) return;
      const raw = typeof event.data === "string" ? event.data : String(event.data);
      const parsed = parseServerMessage(raw);
      if (!parsed.ok) return;
      if (parsed.message.type === "pong") clearHeartbeat();
      if (!messageSeq(parsed.message, seqState)) return;
      options.handlers.onMessage(parsed.message);
    };

    current.onerror = () => {
      // The close event that follows decides whether to reconnect.
    };

    current.onclose = (event) => {
      if (socket !== current) return;
      detach(current);
      socket = null;
      if (pingTimer !== null) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
      if (pongTimer !== null) {
        clearTimeout(pongTimer);
        pongTimer = null;
      }
      const info: ConnectionStatusInfo = {
        ...(event.code === undefined ? {} : { code: event.code }),
        ...(event.reason === undefined ? {} : { reason: event.reason }),
      };
      if (disposed) {
        setStatus("closed", info);
        return;
      }
      if (event.code === REPLACED_CLOSE_CODE || event.reason === "replaced") {
        disposed = true;
        setStatus("closed", info);
        return;
      }
      scheduleReconnect(info);
    };
  };

  open();

  const closeConnection = (code = 1000, reason = ""): void => {
    if (disposed) return;
    disposed = true;
    clearTimers();
    const current = socket;
    socket = null;
    if (current !== null) {
      detach(current);
      try {
        current.close(code, reason);
      } catch {
        // already closed
      }
    }
    setStatus("closed", { code, ...(reason === "" ? {} : { reason }) });
  };

  return {
    get status() {
      return status;
    },
    send(message: ClientMessage): boolean {
      if (socket === null || status !== "connected") return false;
      return sendOnSocket(socket, message);
    },
    close: closeConnection,
    dispose(): void {
      closeConnection(1000, "disposed");
    },
  };
}
