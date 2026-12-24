/**
 * Cliente leve do Quick match (F7 I8b): abre o WebSocket sem enviar `hello`
 * (o servidor aceita `queue` antes de `hello`) e entrega as mensagens `queue`
 * e `error` ao hub. Também mantém a extensão do controller remoto, que apenas
 * reconhece frames `queue` recebidos fora do fluxo da partida.
 */

import {
  PROTOCOL_VERSION,
  parseServerMessage,
  type ClientMessage,
  type DeckChoice,
  type MatchMode,
  type ServerMessage,
  type WebSocketFactory,
  type WebSocketLike,
} from "@/lib/sim/online";
import type { RemoteControllerExtension } from "../types";

export function createQueueExtension(): RemoteControllerExtension {
  return {
    name: "queue",
    handleServerMessage(message) {
      return message.type === "queue";
    },
  };
}

export interface QueueJoinOptions {
  readonly name?: string;
  readonly deck?: DeckChoice;
  /** Casual when omitted (keeps old Quick match clients byte-compatible). */
  readonly mode?: MatchMode;
  /** Best of 3 (#1488); absent is a single game. Needs a socket opened with `?series=1`. */
  readonly bestOf?: 3;
  /** Access token for account-backed queues (ranked); omitted for guests. */
  readonly authToken?: string;
}

/**
 * Builds the `queue join` message for a mode. Casual is the default and omits
 * `mode` so old servers/clients keep the same Quick match flow; an auth token
 * is only included when present (never stored or logged here).
 */
export function queueJoinMessage(
  options: QueueJoinOptions = {},
): Extract<ClientMessage, { type: "queue" }> {
  const mode = options.mode ?? "casual";
  const token = options.authToken?.trim();
  return {
    type: "queue",
    v: PROTOCOL_VERSION,
    action: "join",
    ...(mode === "casual" ? {} : { mode }),
    ...(options.bestOf === undefined ? {} : { bestOf: options.bestOf }),
    ...(options.name === undefined ? {} : { name: options.name }),
    ...(options.deck === undefined ? {} : { deck: options.deck }),
    ...(token === undefined || token === "" ? {} : { authToken: token }),
  };
}

/** Builds the `queue cancel` message for leaving a waiting queue. */
export function queueCancelMessage(): Extract<ClientMessage, { type: "queue" }> {
  return { type: "queue", v: PROTOCOL_VERSION, action: "cancel" };
}

export type QuickMatchConnectionStatus = "connecting" | "connected" | "closed";

export interface QuickMatchClientOptions {
  readonly url: string;
  readonly WebSocketImpl?: WebSocketFactory;
  readonly onQueue: (message: Extract<ServerMessage, { type: "queue" }>) => void;
  readonly onError: (message: Extract<ServerMessage, { type: "error" }>) => void;
  readonly onStatus?: (status: QuickMatchConnectionStatus) => void;
}

export interface QuickMatchClient {
  readonly status: QuickMatchConnectionStatus;
  send(message: ClientMessage): boolean;
  /**
   * Cancels the queue request: sends `queue cancel` when the socket is open
   * and reports true so the hub waits for the server reply. Before the socket
   * opens (or if the send fails) it only closes locally and returns false, so
   * cancelling during the handshake is silent instead of an error.
   */
  cancel(): boolean;
  close(): void;
  dispose(): void;
}

const OPEN = 1;

/**
 * Opens a queue-only socket: no `hello`, no reconnect. The hub owns the
 * waiting/cancel/error UI and navigates to the room once matched.
 */
export function connectQuickMatch(options: QuickMatchClientOptions): QuickMatchClient {
  const Impl =
    options.WebSocketImpl ?? (globalThis.WebSocket as unknown as WebSocketFactory | undefined);
  if (Impl === undefined) throw new Error("WebSocket is not available in this environment");

  let status: QuickMatchConnectionStatus = "connecting";
  let disposed = false;
  const setStatus = (next: QuickMatchConnectionStatus): void => {
    if (status === next) return;
    status = next;
    options.onStatus?.(next);
  };

  const socket: WebSocketLike = new Impl(options.url);
  const detach = (): void => {
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
  };

  socket.onopen = () => {
    if (disposed) return;
    setStatus("connected");
  };

  socket.onmessage = (event) => {
    if (disposed) return;
    const raw = typeof event.data === "string" ? event.data : String(event.data);
    const parsed = parseServerMessage(raw);
    if (!parsed.ok) {
      // Servidor mais novo que a página: sem isto a fila esperaria para sempre.
      if (parsed.code === "unsupported_version") {
        options.onError({
          type: "error",
          v: PROTOCOL_VERSION,
          code: "unsupported_version",
          message: parsed.message,
        });
      }
      return;
    }
    const message = parsed.message;
    if (message.type === "queue") options.onQueue(message);
    else if (message.type === "error") options.onError(message);
  };

  socket.onerror = () => {
    // The close event decides the unreachable state.
  };

  socket.onclose = () => {
    if (disposed) return;
    setStatus("closed");
  };

  const close = (): void => {
    if (disposed) return;
    disposed = true;
    detach();
    try {
      socket.close(1000, "disposed");
    } catch {
      // already closed
    }
    status = "closed";
  };

  const sendCancel = (): boolean => {
    if (disposed || status !== "connected" || socket.readyState !== OPEN) return false;
    try {
      socket.send(JSON.stringify(queueCancelMessage()));
      return true;
    } catch {
      return false;
    }
  };

  return {
    get status() {
      return status;
    },
    send(message: ClientMessage): boolean {
      if (disposed || socket.readyState !== OPEN) return false;
      try {
        socket.send(JSON.stringify(message));
        return true;
      } catch {
        return false;
      }
    },
    cancel(): boolean {
      if (sendCancel()) return true;
      close();
      return false;
    },
    close,
    dispose: close,
  };
}
