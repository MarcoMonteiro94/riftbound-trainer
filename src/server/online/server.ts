/**
 * Servidor HTTP + WebSocket do online (F7 I2, seção 5.2/14 de
 * docs/online-architecture.md): `WebSocketServer` em `/ws` com `maxPayload`,
 * timeout de handshake, heartbeat ping/pong, backpressure via
 * `bufferedAmount`, close `4001` ao substituir assento, rate limit simples e
 * `/health` para o fixture/E2E saber que o processo subiu.
 *
 * O transporte não conhece regras do jogo: valida o envelope Zod do protocolo
 * e passa a mensagem ao `RoomManager`.
 */

import {
  createServer,
  type IncomingMessage,
  type Server as HttpServer,
  type ServerResponse,
} from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import {
  MAX_MESSAGE_BYTES,
  PROTOCOL_VERSION,
  parseClientMessage,
  type ClientMessage,
  type GetSavedDeck,
  type ServerMessage,
  type TransportErrorCode,
} from "@/lib/sim/online";
import { MemoryOnlineStore, type OnlineStore } from "@/lib/sim/online";
import { RoomManager, type RoomConnection } from "./rooms";
import { ensureQueueService, type QueueService } from "./queue-service";

/** Headroom above `MAX_SERVER_MESSAGE_BYTES` so a long-match snapshot never trips backpressure. */
export const DEFAULT_MAX_BUFFERED_BYTES = 2 * 1024 * 1024;

export interface RateLimitOptions {
  /** Max messages accepted per connection inside `windowMs` (default 60). */
  readonly maxMessages?: number;
  /** Sliding window in ms (default 1000). */
  readonly windowMs?: number;
}

export interface OnlineServerOptions {
  readonly port?: number;
  readonly host?: string;
  readonly store?: OnlineStore;
  readonly manager?: RoomManager;
  readonly maxPayload?: number;
  readonly handshakeTimeoutMs?: number;
  readonly heartbeatIntervalMs?: number;
  readonly maxBufferedBytes?: number;
  readonly rateLimit?: RateLimitOptions;
  readonly now?: () => number;
  /** Saved-deck lookup used by lobby `saved` choices. */
  readonly getSavedDeck?: GetSavedDeck;
  readonly actionTimeoutMs?: number;
  readonly disconnectGraceMs?: number;
}

export interface RunningOnlineServer {
  readonly port: number;
  readonly host: string;
  readonly url: string;
  readonly wsUrl: string;
  readonly manager: RoomManager;
  readonly store: OnlineStore;
  readonly queue: QueueService;
  close(): Promise<void>;
}

/** Minimal socket surface used to send one server message (testable backpressure). */
export interface SendableSocket {
  readonly readyState: number;
  readonly bufferedAmount: number;
  send(data: string): void;
  terminate(): void;
}

function sendError(
  ws: SendableSocket,
  code: TransportErrorCode,
  message: string,
  maxBufferedBytes: number,
): void {
  sendServerMessage(
    ws,
    {
      type: "error",
      v: PROTOCOL_VERSION,
      code,
      message,
    },
    maxBufferedBytes,
  );
}

export function sendServerMessage(
  ws: SendableSocket,
  message: ServerMessage,
  maxBufferedBytes: number,
): boolean {
  if (ws.readyState !== WebSocket.OPEN) return false;
  if (ws.bufferedAmount > maxBufferedBytes) {
    ws.terminate();
    return false;
  }
  try {
    ws.send(JSON.stringify(message));
  } catch {
    ws.terminate();
    return false;
  }
  if (ws.bufferedAmount > maxBufferedBytes) {
    ws.terminate();
    return false;
  }
  return true;
}

function rawToString(data: unknown): string {
  if (typeof data === "string") return data;
  if (Buffer.isBuffer(data)) return data.toString("utf8");
  if (Array.isArray(data)) return Buffer.concat(data as Buffer[]).toString("utf8");
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString("utf8");
  return String(data);
}

/** Creates and starts an online server; port 0 asks the OS for an ephemeral port. */
export async function startOnlineServer(
  options: OnlineServerOptions = {},
): Promise<RunningOnlineServer> {
  const createdStore = options.store === undefined;
  const store = options.store ?? new MemoryOnlineStore();
  const manager =
    options.manager ??
    new RoomManager({
      store,
      ...(options.now === undefined ? {} : { now: options.now }),
      ...(options.getSavedDeck === undefined ? {} : { getSavedDeck: options.getSavedDeck }),
      ...(options.actionTimeoutMs === undefined
        ? {}
        : { actionTimeoutMs: options.actionTimeoutMs }),
      ...(options.disconnectGraceMs === undefined
        ? {}
        : { disconnectGraceMs: options.disconnectGraceMs }),
    });
  const queue = ensureQueueService(manager.runtime);
  const now = options.now ?? (() => Date.now());
  const maxPayload = options.maxPayload ?? MAX_MESSAGE_BYTES;
  const handshakeTimeoutMs = options.handshakeTimeoutMs ?? 10_000;
  const heartbeatIntervalMs = options.heartbeatIntervalMs ?? 30_000;
  const maxBufferedBytes = options.maxBufferedBytes ?? DEFAULT_MAX_BUFFERED_BYTES;
  const rateMax = options.rateLimit?.maxMessages ?? 60;
  const rateWindow = options.rateLimit?.windowMs ?? 1000;
  const host = options.host ?? "127.0.0.1";

  const httpServer: HttpServer = createServer((req: IncomingMessage, res: ServerResponse) => {
    const pathname = new URL(req.url ?? "/", "http://localhost").pathname;
    if (req.method === "GET" && pathname === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.method === "GET" && pathname === "/") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ service: "riftbound-online", protocol: PROTOCOL_VERSION }));
      return;
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "not_found" }));
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload, clientTracking: true });
  const alive = new WeakMap<WebSocket, boolean>();
  let nextConnectionId = 1;
  let closed = false;

  httpServer.on("upgrade", (req, socket, head) => {
    if (closed) {
      socket.destroy();
      return;
    }
    const pathname = new URL(req.url ?? "/", "http://localhost").pathname;
    if (pathname !== "/ws") {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  });

  wss.on("connection", (ws: WebSocket) => {
    const id = `conn-${nextConnectionId}`;
    nextConnectionId += 1;
    const connection: RoomConnection = {
      id,
      send(message: ServerMessage): void {
        sendServerMessage(ws, message, maxBufferedBytes);
      },
      close(code?: number, reason?: string): void {
        try {
          ws.close(code, reason);
        } catch {
          ws.terminate();
        }
      },
    };

    let helloed = false;
    let handshakeTimer: ReturnType<typeof setTimeout> | null = null;
    const messageTimes: number[] = [];
    alive.set(ws, true);

    if (handshakeTimeoutMs > 0) {
      handshakeTimer = setTimeout(() => {
        handshakeTimer = null;
        if (!helloed && ws.readyState === WebSocket.OPEN) {
          ws.close(4008, "Handshake timeout");
        }
      }, handshakeTimeoutMs);
    }

    ws.on("pong", () => {
      alive.set(ws, true);
    });

    ws.on("error", () => {
      // The close event cleans the room binding; ws reports oversized frames here.
    });

    ws.on("message", (data) => {
      if (closed) return;
      const timestamp = now();
      while (messageTimes.length > 0 && messageTimes[0]! <= timestamp - rateWindow) {
        messageTimes.shift();
      }
      if (messageTimes.length >= rateMax) {
        sendError(ws, "rate_limited", "Too many messages; slow down", maxBufferedBytes);
        return;
      }
      messageTimes.push(timestamp);

      const parsed = parseClientMessage(rawToString(data));
      if (!parsed.ok) {
        sendServerMessage(
          ws,
          { type: "error", v: PROTOCOL_VERSION, code: parsed.code, message: parsed.message },
          maxBufferedBytes,
        );
        return;
      }
      const message: ClientMessage = parsed.message;
      if (message.type === "ping") {
        sendServerMessage(
          ws,
          { type: "pong", v: PROTOCOL_VERSION, nonce: message.nonce, now: timestamp },
          maxBufferedBytes,
        );
        return;
      }
      if (message.type === "hello") {
        helloed = true;
        if (handshakeTimer !== null) {
          clearTimeout(handshakeTimer);
          handshakeTimer = null;
        }
      } else if (message.type === "queue") {
        if (handshakeTimer !== null) {
          clearTimeout(handshakeTimer);
          handshakeTimer = null;
        }
      } else if (!helloed && manager.runtime.bindingOf(connection) === undefined) {
        // A Quick match socket is bound to its seat without a hello; the queue
        // service already authenticated it when pairing.
        sendError(ws, "unauthorized", "Expected a hello message first", maxBufferedBytes);
        return;
      }
      void manager.handleMessage(connection, message);
    });

    ws.on("close", () => {
      if (handshakeTimer !== null) {
        clearTimeout(handshakeTimer);
        handshakeTimer = null;
      }
      alive.delete(ws);
      void manager.handleDisconnect(connection);
    });
  });

  const heartbeatTimer =
    heartbeatIntervalMs > 0
      ? setInterval(() => {
          for (const ws of wss.clients) {
            if (ws.readyState !== WebSocket.OPEN) continue;
            if (alive.get(ws) !== true) {
              ws.terminate();
              continue;
            }
            alive.set(ws, false);
            try {
              ws.ping();
            } catch {
              ws.terminate();
            }
          }
        }, heartbeatIntervalMs)
      : null;
  heartbeatTimer?.unref?.();

  const port = options.port ?? 3001;
  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => {
      httpServer.off("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      httpServer.off("error", onError);
      resolve();
    };
    httpServer.once("error", onError);
    httpServer.once("listening", onListening);
    httpServer.listen(port, host);
  });
  const address = httpServer.address();
  const actualPort = typeof address === "object" && address !== null ? address.port : port;

  return {
    port: actualPort,
    host,
    url: `http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${actualPort}`,
    wsUrl: `ws://${host === "0.0.0.0" ? "127.0.0.1" : host}:${actualPort}/ws`,
    manager,
    store,
    queue,
    async close(): Promise<void> {
      if (closed) return;
      closed = true;
      queue.close();
      if (heartbeatTimer !== null) clearInterval(heartbeatTimer);
      for (const ws of wss.clients) {
        try {
          ws.close(1001, "Server shutting down");
        } catch {
          ws.terminate();
        }
      }
      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(() => {
          for (const ws of wss.clients) ws.terminate();
          finish();
        }, 100);
        timer.unref?.();
        wss.close(() => finish());
      });
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
      await manager.drain();
      if (createdStore) await store.close?.();
    },
  };
}
