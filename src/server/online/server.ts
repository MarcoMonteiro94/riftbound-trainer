/**
 * Servidor HTTP + WebSocket do online (F7 I2, seção 5.2/14 de
 * docs/online-architecture.md): `WebSocketServer` em `/ws` com `maxPayload`,
 * timeout de handshake, heartbeat ping/pong, backpressure via
 * `bufferedAmount`, close `4001` ao substituir assento, rate limit simples e
 * `/health` para o fixture/E2E saber que o processo subiu.
 *
 * Hardening de exposição pública (#995): allowlist de Origin, limites globais e
 * por IP de conexões/quartos, rate limit por IP em create/join/queue, timeouts
 * HTTP/keepalive, `/readyz` com o banco, logs estruturados sem stack/token e
 * erro interno genérico. O transporte não conhece regras do jogo: valida o
 * envelope Zod do protocolo e passa a mensagem ao `RoomManager`.
 */

import {
  createServer,
  type IncomingMessage,
  type Server as HttpServer,
  type ServerResponse,
} from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import {
  MAX_AUTH_TOKEN_LENGTH,
  MAX_MESSAGE_BYTES,
  PROTOCOL_VERSION,
  SEASON_PATTERN,
  freshRankedProfile,
  isSeriesRequest,
  parseClientMessage,
  rankedProfileView,
  seasonFor,
  type ClientMessage,
  type GetSavedDeck,
  type ServerMessage,
  type TransportErrorCode,
} from "@/lib/sim/online";
import { MemoryOnlineStore, type OnlineStore } from "@/lib/sim/online";
import { BETA_REQUIRED_ERROR, BETA_REQUIRED_MESSAGE } from "@/lib/beta-access";
import { DEFAULT_ONLINE_CONFIG, isOriginAllowed } from "./config";
import type { AccessTokenVerifier } from "./identity";
import { createStructuredLogger, errorSummary, type OnlineLogger } from "./log";
import { RoomManager, type RoomConnection } from "./rooms";
import type { PersonaPlayer, PersonaSettings } from "./personas";
import type { SearchQueue } from "./search-queue";
import { ensureQueueService, type QueueService } from "./queue-service";
import { SlidingWindowLimiter, resolveClientIp, type ClientIpHeader } from "./security";
import { onlineBuildVersion } from "./version";

/** Headroom above `MAX_SERVER_MESSAGE_BYTES` so a long-match snapshot never trips backpressure. */
export const DEFAULT_MAX_BUFFERED_BYTES = 2 * 1024 * 1024;

export interface RateLimitOptions {
  /** Max messages accepted per connection inside `windowMs` (default 60). */
  readonly maxMessages?: number;
  /** Sliding window in ms (default 1000). */
  readonly windowMs?: number;
}

export interface ActionRateLimitOptions {
  /** Max create/join/queue actions per IP inside `windowMs` (default 60). */
  readonly maxActions?: number;
  /** Sliding window in ms (default 10 s). */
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
  readonly actionRateLimit?: ActionRateLimitOptions;
  /** Per-account message rate limit for authenticated connections (default `rateLimit`). */
  readonly accountRateLimit?: RateLimitOptions;
  /** Per-account queue join limit (default `actionRateLimit`). */
  readonly accountActionRateLimit?: ActionRateLimitOptions;
  /** Normalized origins allowed on the upgrade; undefined allows any origin (dev default). */
  readonly allowedOrigins?: readonly string[];
  /** Global WebSocket connection cap (default 500). */
  readonly maxConnections?: number;
  /** WebSocket connections per client IP (default 200). */
  readonly maxConnectionsPerIp?: number;
  /** Active rooms a client IP may have created/joined (default 20). */
  readonly maxRoomsPerIp?: number;
  /** Trust the proxy IP header (`clientIpHeader`; Caddy X-Forwarded-For or Fly-Client-IP), never on a public socket. */
  readonly trustProxy?: boolean;
  /** Proxy header that carries the client IP when `trustProxy` is on. */
  readonly clientIpHeader?: ClientIpHeader;
  readonly httpKeepAliveTimeoutMs?: number;
  readonly httpHeadersTimeoutMs?: number;
  readonly httpRequestTimeoutMs?: number;
  /** Readiness probe for `/readyz` (rejects/false -> 503); absent means always ready. */
  readonly readyCheck?: () => Promise<boolean | void>;
  /** Commit SHA reported by `/version`; defaults to the build-time SHA or `unknown`. */
  readonly version?: string;
  readonly logger?: OnlineLogger;
  readonly now?: () => number;
  /** Saved-deck lookup used by lobby `saved` choices. */
  readonly getSavedDeck?: GetSavedDeck;
  /** Verifies the optional account access token (Supabase or E2E test verifier). */
  readonly verifyAccessToken?: AccessTokenVerifier;
  readonly actionTimeoutMs?: number;
  readonly disconnectGraceMs?: number;
  /** Best of 3 (#1487): sideboarding window between games (default 180 s). */
  readonly seriesSideboardMs?: number;
  /** Best of 3 (#1487): Ranked queue matches are series (default off). */
  readonly rankedBestOf3?: boolean;
  /** Short TTL for a finished room with seats disconnected (default 30 s). */
  readonly finishedRoomTtlMs?: number;
  /** Short TTL after a playing room is abandoned by `leave` or disconnect (default 30 s). */
  readonly abandonedRoomTtlMs?: number;
  /** Periodic expired-room sweep in ms (default 10 s; 0 disables the timer). */
  readonly sweepIntervalMs?: number;
  /** Persona simulation settings (#1315); disabled by default. */
  readonly persona?: Partial<PersonaSettings>;
  /** Persona move chooser (`serverPersonaPlayer`, #1356). */
  readonly personaPlayer?: PersonaPlayer;
  /** Queue of the persona searches (default: the process queue). */
  readonly personaSearch?: SearchQueue;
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
  about?: "series",
): void {
  sendServerMessage(
    ws,
    {
      type: "error",
      v: PROTOCOL_VERSION,
      code,
      message,
      ...(about === undefined ? {} : { about }),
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

async function handleRankedMe(
  req: IncomingMessage,
  res: ServerResponse,
  options: {
    readonly store: OnlineStore;
    readonly verifyAccessToken: AccessTokenVerifier | undefined;
    readonly now: () => number;
    readonly logger: OnlineLogger;
    readonly corsHeaders: Readonly<Record<string, string>>;
  },
): Promise<void> {
  const respond = (status: number, body: Record<string, unknown>): void => {
    if (res.writableEnded || res.destroyed) return;
    res.writeHead(status, {
      ...options.corsHeaders,
      "content-type": "application/json",
      "cache-control": "no-store",
    });
    res.end(JSON.stringify(body));
  };
  const url = new URL(req.url ?? "/", "http://localhost");
  const seasonParam = url.searchParams.get("season");
  if (seasonParam !== null && !SEASON_PATTERN.test(seasonParam)) {
    respond(400, { error: "invalid_request", message: "Season must be YYYY-MM" });
    return;
  }
  if (options.verifyAccessToken === undefined) {
    respond(401, {
      error: "not_configured",
      message: "Account sign-in is not configured on this server",
    });
    return;
  }
  const header = req.headers.authorization;
  const token =
    typeof header === "string" && header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (token === "") {
    respond(401, { error: "unauthorized", message: "Sign in to view your Ranked rating" });
    return;
  }
  if (token.length > MAX_AUTH_TOKEN_LENGTH) {
    respond(401, { error: "unauthorized", message: "Invalid account token" });
    return;
  }
  let account: Awaited<ReturnType<AccessTokenVerifier>> = null;
  try {
    account = await options.verifyAccessToken(token);
  } catch {
    account = null;
  }
  if (account === null) {
    respond(401, { error: "unauthorized", message: "Invalid account token" });
    return;
  }
  if (!account.beta) {
    respond(403, { error: BETA_REQUIRED_ERROR, message: BETA_REQUIRED_MESSAGE });
    return;
  }
  const season = seasonParam ?? seasonFor(options.now());
  try {
    const profile =
      (await options.store.getRankedProfile(account.id, season)) ??
      freshRankedProfile(account.id, season);
    respond(200, rankedProfileView(profile) as unknown as Record<string, unknown>);
  } catch (error) {
    options.logger.error("ranked_profile_failed", { error: errorSummary(error) });
    respond(500, { error: "internal_error", message: "Ranked rating is unavailable" });
  }
}

function rejectUpgrade(
  socket: { end(data: string): unknown },
  statusCode: number,
  statusText: string,
): void {
  try {
    socket.end(
      `HTTP/1.1 ${statusCode} ${statusText}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
    );
  } catch {
    // The peer may already have gone away.
  }
}

function requestedOrigin(header: string | string[] | undefined): string | undefined {
  if (header === undefined) return undefined;
  return Array.isArray(header) ? header[0] : header;
}

/** Creates and starts an online server; port 0 asks the OS for an ephemeral port. */
export async function startOnlineServer(
  options: OnlineServerOptions = {},
): Promise<RunningOnlineServer> {
  const defaults = DEFAULT_ONLINE_CONFIG;
  const createdStore = options.store === undefined;
  const store = options.store ?? new MemoryOnlineStore();
  const logger = options.logger ?? createStructuredLogger();
  const manager =
    options.manager ??
    new RoomManager({
      store,
      ...(options.now === undefined ? {} : { now: options.now }),
      ...(options.getSavedDeck === undefined ? {} : { getSavedDeck: options.getSavedDeck }),
      ...(options.verifyAccessToken === undefined
        ? {}
        : { verifyAccessToken: options.verifyAccessToken }),
      ...(options.actionTimeoutMs === undefined
        ? {}
        : { actionTimeoutMs: options.actionTimeoutMs }),
      ...(options.disconnectGraceMs === undefined
        ? {}
        : { disconnectGraceMs: options.disconnectGraceMs }),
      ...(options.seriesSideboardMs === undefined
        ? {}
        : { seriesSideboardMs: options.seriesSideboardMs }),
      ...(options.rankedBestOf3 === undefined ? {} : { rankedBestOf3: options.rankedBestOf3 }),
      ...(options.finishedRoomTtlMs === undefined
        ? {}
        : { finishedRoomTtlMs: options.finishedRoomTtlMs }),
      ...(options.abandonedRoomTtlMs === undefined
        ? {}
        : { abandonedRoomTtlMs: options.abandonedRoomTtlMs }),
      ...(options.sweepIntervalMs === undefined
        ? {}
        : { sweepIntervalMs: options.sweepIntervalMs }),
      ...(options.persona === undefined ? {} : { persona: options.persona }),
      ...(options.personaPlayer === undefined ? {} : { personaPlayer: options.personaPlayer }),
      ...(options.personaSearch === undefined ? {} : { personaSearch: options.personaSearch }),
      logger,
      onError: (error) => logger.error("room_error", { error: errorSummary(error) }),
    });
  const now = options.now ?? (() => Date.now());
  const actionMax = options.actionRateLimit?.maxActions ?? defaults.actionRateLimit.maxActions;
  const actionWindow = options.actionRateLimit?.windowMs ?? defaults.actionRateLimit.windowMs;
  const queue = ensureQueueService(manager.runtime, {
    now,
    accountActionRateLimit: {
      maxActions: options.accountActionRateLimit?.maxActions ?? actionMax,
      windowMs: options.accountActionRateLimit?.windowMs ?? actionWindow,
    },
  });
  const maxPayload = options.maxPayload ?? MAX_MESSAGE_BYTES;
  const handshakeTimeoutMs = options.handshakeTimeoutMs ?? defaults.handshakeTimeoutMs;
  const heartbeatIntervalMs = options.heartbeatIntervalMs ?? defaults.heartbeatIntervalMs;
  const maxBufferedBytes = options.maxBufferedBytes ?? DEFAULT_MAX_BUFFERED_BYTES;
  const rateMax = options.rateLimit?.maxMessages ?? defaults.rateLimit.maxMessages;
  const rateWindow = options.rateLimit?.windowMs ?? defaults.rateLimit.windowMs;
  const accountRateMax = options.accountRateLimit?.maxMessages ?? rateMax;
  const accountRateWindow = options.accountRateLimit?.windowMs ?? rateWindow;
  const allowedOrigins = options.allowedOrigins;
  const maxConnections = Math.max(1, options.maxConnections ?? defaults.maxConnections);
  const maxConnectionsPerIp = Math.max(
    1,
    options.maxConnectionsPerIp ?? defaults.maxConnectionsPerIp,
  );
  const maxRoomsPerIp = Math.max(1, options.maxRoomsPerIp ?? defaults.maxRoomsPerIp);
  const trustProxy = options.trustProxy ?? defaults.trustProxy;
  const clientIpHeader = options.clientIpHeader ?? defaults.clientIpHeader;
  const httpKeepAliveTimeoutMs = options.httpKeepAliveTimeoutMs ?? defaults.httpKeepAliveTimeoutMs;
  const httpHeadersTimeoutMs = options.httpHeadersTimeoutMs ?? defaults.httpHeadersTimeoutMs;
  const httpRequestTimeoutMs = options.httpRequestTimeoutMs ?? defaults.httpRequestTimeoutMs;
  const readyCheck = options.readyCheck;
  const version = options.version?.trim() || onlineBuildVersion();
  const host = options.host ?? defaults.host;

  const actionLimiter = new SlidingWindowLimiter(actionMax, actionWindow);
  const accountMessageLimiter = new SlidingWindowLimiter(accountRateMax, accountRateWindow);
  let totalConnections = 0;
  const connectionsByIp = new Map<string, number>();
  const roomsByIp = new Map<string, Set<string>>();
  const reservedRoomsByIp = new Map<string, number>();

  const releaseRoomReservation = (ip: string): void => {
    const count = reservedRoomsByIp.get(ip) ?? 0;
    if (count <= 1) reservedRoomsByIp.delete(ip);
    else reservedRoomsByIp.set(ip, count - 1);
  };

  const trackRoom = (ip: string, roomCode: string): void => {
    let rooms = roomsByIp.get(ip);
    if (rooms === undefined) {
      rooms = new Set<string>();
      roomsByIp.set(ip, rooms);
    }
    rooms.add(roomCode);
  };

  const pruneTrackedRooms = (ip: string): void => {
    const rooms = roomsByIp.get(ip);
    if (rooms === undefined) return;
    for (const code of [...rooms]) {
      if (!manager.runtime.roomsByCode.has(code)) rooms.delete(code);
    }
    if (rooms.size === 0) roomsByIp.delete(ip);
  };

  const activeRoomCount = (ip: string): number => {
    pruneTrackedRooms(ip);
    return (roomsByIp.get(ip)?.size ?? 0) + (reservedRoomsByIp.get(ip) ?? 0);
  };

  const httpServer: HttpServer = createServer((req: IncomingMessage, res: ServerResponse) => {
    const pathname = new URL(req.url ?? "/", "http://localhost").pathname;
    const requestOrigin = requestedOrigin(req.headers.origin);
    const corsHeaders: Record<string, string> =
      requestOrigin !== undefined && isOriginAllowed(requestOrigin, allowedOrigins)
        ? {
            "access-control-allow-origin": requestOrigin,
            "access-control-allow-headers": "authorization, content-type",
            "access-control-allow-methods": "GET, OPTIONS",
            vary: "Origin",
          }
        : {};
    if (req.method === "GET" && pathname === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.method === "GET" && pathname === "/version") {
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify({ version }));
      return;
    }
    if (req.method === "GET" && pathname === "/readyz") {
      const respond = (ready: boolean): void => {
        if (res.writableEnded || res.destroyed) return;
        res.writeHead(ready ? 200 : 503, {
          "content-type": "application/json",
          "cache-control": "no-store",
        });
        res.end(JSON.stringify({ ok: ready, ready }));
      };
      if (readyCheck === undefined) {
        respond(true);
        return;
      }
      void Promise.resolve()
        .then(() => readyCheck())
        .then(
          (result) => respond(result !== false),
          (error: unknown) => {
            logger.error("readiness_failed", { error: errorSummary(error) });
            respond(false);
          },
        );
      return;
    }
    if (req.method === "OPTIONS" && pathname === "/ranked/me") {
      res.writeHead(204, corsHeaders);
      res.end();
      return;
    }
    if (req.method === "GET" && pathname === "/ranked/me") {
      void handleRankedMe(req, res, {
        store,
        verifyAccessToken: options.verifyAccessToken,
        now,
        logger,
        corsHeaders,
      }).catch((error: unknown) => {
        logger.error("ranked_profile_failed", { error: errorSummary(error) });
        if (!res.writableEnded && !res.destroyed) {
          res.writeHead(500, {
            ...corsHeaders,
            "content-type": "application/json",
            "cache-control": "no-store",
          });
          res.end(
            JSON.stringify({ error: "internal_error", message: "Ranked rating is unavailable" }),
          );
        }
      });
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
  httpServer.keepAliveTimeout = httpKeepAliveTimeoutMs;
  httpServer.headersTimeout = httpHeadersTimeoutMs;
  httpServer.requestTimeout = httpRequestTimeoutMs;

  const wss = new WebSocketServer({ noServer: true, maxPayload, clientTracking: true });
  const alive = new WeakMap<WebSocket, boolean>();
  let nextConnectionId = 1;
  let closed = false;

  wss.on("error", (error) => {
    logger.error("ws_server_error", { error: errorSummary(error) });
  });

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
    const ip = resolveClientIp(req, trustProxy, clientIpHeader);
    const origin = requestedOrigin(req.headers.origin);
    if (!isOriginAllowed(origin, allowedOrigins)) {
      logger.warn("origin_rejected", { ip, origin: origin ?? null });
      rejectUpgrade(socket, 403, "Forbidden");
      return;
    }
    if (totalConnections >= maxConnections) {
      logger.warn("connection_limit_rejected", { ip, limit: "global", max: maxConnections });
      rejectUpgrade(socket, 503, "Service Unavailable");
      return;
    }
    if ((connectionsByIp.get(ip) ?? 0) >= maxConnectionsPerIp) {
      logger.warn("connection_limit_rejected", {
        ip,
        limit: "ip",
        max: maxConnectionsPerIp,
      });
      rejectUpgrade(socket, 503, "Service Unavailable");
      return;
    }
    try {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit("connection", ws, req);
      });
    } catch (error) {
      logger.error("ws_upgrade_failed", { error: errorSummary(error) });
      socket.destroy();
    }
  });

  wss.on("connection", (ws: WebSocket, req: IncomingMessage) => {
    const id = `conn-${nextConnectionId}`;
    nextConnectionId += 1;
    const ip = resolveClientIp(req, trustProxy, clientIpHeader);
    totalConnections += 1;
    connectionsByIp.set(ip, (connectionsByIp.get(ip) ?? 0) + 1);
    let pendingCreate = false;

    const connection: RoomConnection = {
      id,
      // #1487: the page says it can show a best of 3; older servers ignore the query.
      ...(new URL(req.url ?? "/", "http://localhost").searchParams.get("series") === "1"
        ? { series: true }
        : {}),
      send(message: ServerMessage): void {
        if (pendingCreate) {
          if (message.type === "welcome") {
            pendingCreate = false;
            releaseRoomReservation(ip);
          } else if (message.type === "error") {
            pendingCreate = false;
            releaseRoomReservation(ip);
          }
        }
        if (message.type === "welcome") trackRoom(ip, message.roomCode);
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

    /** A series page must know whether the refused message was its series request. */
    const tooManyMessages = (request: ClientMessage | undefined): void => {
      const series =
        connection.series === true && request !== undefined && isSeriesRequest(request.type);
      sendError(
        ws,
        "rate_limited",
        "Too many messages; slow down",
        maxBufferedBytes,
        series ? "series" : undefined,
      );
    };

    ws.on("message", (data) => {
      if (closed) return;
      const timestamp = now();
      while (messageTimes.length > 0 && messageTimes[0]! <= timestamp - rateWindow) {
        messageTimes.shift();
      }
      if (messageTimes.length >= rateMax) {
        const refused =
          connection.series === true ? parseClientMessage(rawToString(data)) : undefined;
        tooManyMessages(refused?.ok === true ? refused.message : undefined);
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
      if (connection.accountId !== undefined) {
        if (!accountMessageLimiter.allow(connection.accountId, timestamp)) {
          logger.warn("account_rate_limited", { limit: "account" });
          tooManyMessages(message);
          return;
        }
      }
      if (message.type === "ping") {
        sendServerMessage(
          ws,
          { type: "pong", v: PROTOCOL_VERSION, nonce: message.nonce, now: timestamp },
          maxBufferedBytes,
        );
        return;
      }

      const isRateLimitedAction =
        message.type === "queue" ||
        (message.type === "hello" && (message.action === "create" || message.action === "join"));
      if (isRateLimitedAction) {
        const action =
          message.type === "queue" ? `queue_${message.action}` : `hello_${message.action}`;
        if (!actionLimiter.allow(ip, timestamp)) {
          logger.warn("action_rate_limited", { ip, action });
          sendError(ws, "rate_limited", "Too many room actions; slow down", maxBufferedBytes);
          return;
        }
        if (
          message.type === "hello" &&
          message.action === "create" &&
          !pendingCreate &&
          manager.runtime.bindingOf(connection) === undefined
        ) {
          if (activeRoomCount(ip) >= maxRoomsPerIp) {
            logger.warn("room_limit_rejected", { ip, max: maxRoomsPerIp });
            sendError(
              ws,
              "rate_limited",
              "Too many active rooms from this address; close one first",
              maxBufferedBytes,
            );
            return;
          }
          pendingCreate = true;
          reservedRoomsByIp.set(ip, (reservedRoomsByIp.get(ip) ?? 0) + 1);
        } else if (message.type === "hello" && message.action === "join") {
          pruneTrackedRooms(ip);
          const alreadyTracked =
            message.roomCode !== undefined && roomsByIp.get(ip)?.has(message.roomCode) === true;
          if (!alreadyTracked && activeRoomCount(ip) >= maxRoomsPerIp) {
            logger.warn("room_limit_rejected", { ip, max: maxRoomsPerIp, action: "join" });
            sendError(
              ws,
              "rate_limited",
              "Too many active rooms from this address; close one first",
              maxBufferedBytes,
            );
            return;
          }
        }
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
      void manager.handleMessage(connection, message).catch((error: unknown) => {
        logger.error("room_handler_failed", { error: errorSummary(error) });
        sendError(ws, "internal_error", "Something went wrong on the server", maxBufferedBytes);
      });
    });

    ws.on("close", () => {
      if (handshakeTimer !== null) {
        clearTimeout(handshakeTimer);
        handshakeTimer = null;
      }
      if (pendingCreate) {
        pendingCreate = false;
        releaseRoomReservation(ip);
      }
      totalConnections = Math.max(0, totalConnections - 1);
      const remaining = (connectionsByIp.get(ip) ?? 1) - 1;
      if (remaining <= 0) connectionsByIp.delete(ip);
      else connectionsByIp.set(ip, remaining);
      alive.delete(ws);
      void manager.handleDisconnect(connection);
    });
  });

  const heartbeatTimer =
    heartbeatIntervalMs > 0
      ? setInterval(() => {
          const timestamp = now();
          actionLimiter.prune(timestamp);
          accountMessageLimiter.prune(timestamp);
          for (const ip of [...roomsByIp.keys()]) pruneTrackedRooms(ip);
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

  const port = options.port ?? defaults.port;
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
      manager.runtime.notifyServerStopped();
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
      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(() => {
          httpServer.closeAllConnections();
          finish();
        }, 1000);
        timer.unref?.();
        httpServer.close(() => finish());
        httpServer.closeIdleConnections();
      });
      await manager.drain();
      if (createdStore) await store.close?.();
    },
  };
}
