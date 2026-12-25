/**
 * Configuração do servidor online para internet pública (issue #995): allowlist
 * de Origin, limites de conexões/quartos por IP, rate limits, timeouts de
 * socket/keepalive e shutdown. Os defaults preservam o comportamento local
 * (dev, E2E, túnel) e podem ser endurecidos por ambiente no deploy.
 */

import { PERSONA_MAX_SEARCHES } from "./search-queue";
import { DEFAULT_SERIES_SIDEBOARD_MS } from "./series";
import {
  DEFAULT_ABANDONED_ROOM_TTL_MS,
  DEFAULT_FINISHED_ROOM_TTL_MS,
  DEFAULT_SWEEP_INTERVAL_MS,
  DEFAULT_TIMEOUT_POLICY,
  MAX_SERVER_MESSAGE_BYTES,
} from "@/lib/sim/online";
import type { ClientIpHeader } from "./security";
import {
  DEFAULT_PERSONA_SETTINGS,
  heuristicPersonaPlayer,
  PERSONA_PEOPLE_BUDGET,
  plannerPersonaPlayer,
  serverPlannerPlayer,
  type PersonaPlayer,
} from "./personas";

export interface OnlineServerConfig {
  readonly port: number;
  readonly host: string;
  /** Normalized origins allowed on the WebSocket upgrade; undefined allows any origin. */
  readonly allowedOrigins: readonly string[] | undefined;
  readonly maxConnections: number;
  readonly maxConnectionsPerIp: number;
  readonly maxRoomsPerIp: number;
  readonly trustProxy: boolean;
  /** Proxy header carrying the real client IP when `trustProxy` is on. */
  readonly clientIpHeader: ClientIpHeader;
  readonly rateLimit: { readonly maxMessages: number; readonly windowMs: number };
  readonly actionRateLimit: { readonly maxActions: number; readonly windowMs: number };
  readonly handshakeTimeoutMs: number;
  readonly heartbeatIntervalMs: number;
  readonly maxBufferedBytes: number;
  readonly httpKeepAliveTimeoutMs: number;
  readonly httpHeadersTimeoutMs: number;
  readonly httpRequestTimeoutMs: number;
  readonly actionTimeoutMs: number;
  readonly disconnectGraceMs: number;
  /** Best of 3 (#1487): sideboarding window between games. */
  readonly seriesSideboardMs: number;
  /** `ONLINE_RANKED_BO3` (#1487): Ranked queue matches are best of 3. */
  readonly rankedBestOf3: boolean;
  readonly finishedRoomTtlMs: number;
  /** Short TTL after a playing room is abandoned by `leave` or disconnect. */
  readonly abandonedRoomTtlMs: number;
  readonly sweepIntervalMs: number;
  readonly shutdownTimeoutMs: number;
  /** Persona simulation (#1315): off by default; nothing changes in production until enabled. */
  readonly personasEnabled: boolean;
  readonly personaMaxMatches: number;
  /** Persona x persona tables pause while a person plays (#1356); on unless "0". */
  readonly personaPauseTables: boolean;
  /** Turn planner in the server: off (the heuristic plays), only against people, or in every match (#1356, #1501). */
  readonly personaPlanner: "off" | "people" | "all";
  /** Planner plays simulated per decision against a person (#1501). */
  readonly personaPlannerBudget: number;
  /** Planner searches at the same time; above it the heuristic plays (#1501). */
  readonly personaMaxSearches: number;
  /** Max simultaneous persona x persona tables (#1317); 0 disables them. */
  readonly personaTables: number;
  /** Ranked between a person and a persona (#1317); off until persona points stabilize. */
  readonly personaRanked: boolean;
  readonly personaWaitMinMs: number;
  readonly personaWaitMaxMs: number;
  readonly personaTurnTimeScale: number;
  readonly personaTableTimeScale: number;
  /** null: use each persona's own rematch refusal rate. */
  readonly personaRematchRefuseRate: number | null;
}

export const DEFAULT_ONLINE_CONFIG: OnlineServerConfig = {
  port: 3001,
  host: "127.0.0.1",
  allowedOrigins: undefined,
  // 500 global sockets and 200 per IP keep the local load test (~51 sockets on
  // loopback) green; production sets stricter values from .env/compose.
  maxConnections: 500,
  maxConnectionsPerIp: 200,
  maxRoomsPerIp: 20,
  trustProxy: false,
  clientIpHeader: "x-forwarded-for",
  rateLimit: { maxMessages: 60, windowMs: 1000 },
  actionRateLimit: { maxActions: 60, windowMs: 10_000 },
  handshakeTimeoutMs: 10_000,
  heartbeatIntervalMs: 30_000,
  maxBufferedBytes: 2 * MAX_SERVER_MESSAGE_BYTES,
  httpKeepAliveTimeoutMs: 5_000,
  httpHeadersTimeoutMs: 15_000,
  httpRequestTimeoutMs: 30_000,
  actionTimeoutMs: DEFAULT_TIMEOUT_POLICY.actionTimeoutMs,
  disconnectGraceMs: DEFAULT_TIMEOUT_POLICY.disconnectGraceMs,
  seriesSideboardMs: DEFAULT_SERIES_SIDEBOARD_MS,
  rankedBestOf3: false,
  finishedRoomTtlMs: DEFAULT_FINISHED_ROOM_TTL_MS,
  abandonedRoomTtlMs: DEFAULT_ABANDONED_ROOM_TTL_MS,
  sweepIntervalMs: DEFAULT_SWEEP_INTERVAL_MS,
  shutdownTimeoutMs: 10_000,
  personasEnabled: DEFAULT_PERSONA_SETTINGS.enabled,
  personaMaxMatches: DEFAULT_PERSONA_SETTINGS.maxConcurrentMatches,
  personaPlanner: "off",
  personaPlannerBudget: PERSONA_PEOPLE_BUDGET,
  personaMaxSearches: PERSONA_MAX_SEARCHES,
  personaTables: DEFAULT_PERSONA_SETTINGS.tables,
  personaPauseTables: DEFAULT_PERSONA_SETTINGS.pauseTables,
  personaRanked: DEFAULT_PERSONA_SETTINGS.rankedMatches,
  personaWaitMinMs: DEFAULT_PERSONA_SETTINGS.waitMinMs,
  personaWaitMaxMs: DEFAULT_PERSONA_SETTINGS.waitMaxMs,
  personaTurnTimeScale: DEFAULT_PERSONA_SETTINGS.turnTimeScale,
  personaTableTimeScale: DEFAULT_PERSONA_SETTINGS.tableTimeScale,
  personaRematchRefuseRate: DEFAULT_PERSONA_SETTINGS.rematchRefuseRate,
};

/** Who chooses persona moves in the online server (#1356). */
export function serverPersonaPlayer(config: OnlineServerConfig): PersonaPlayer {
  if (config.personaPlanner === "off") return heuristicPersonaPlayer;
  return serverPlannerPlayer({
    tables: config.personaPlanner === "all" ? plannerPersonaPlayer : heuristicPersonaPlayer,
    budget: config.personaPlannerBudget,
  });
}

/** Returns `scheme://host[:port]` normalized, or null when the input is not a bare origin. */
export function normalizeOrigin(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (parsed.username !== "" || parsed.password !== "") return null;
  if (parsed.pathname !== "/" || parsed.search !== "" || parsed.hash !== "") return null;
  if (parsed.origin === "null") return null;
  return `${parsed.protocol}//${parsed.host}`;
}

/**
 * Parses `ALLOWED_ORIGINS` (comma-separated). Empty or absent means no
 * allowlist (local dev/E2E). An invalid entry fails fast instead of silently
 * relaxing the allowlist.
 */
export function parseAllowedOrigins(raw: string | undefined): readonly string[] | undefined {
  if (raw === undefined) return undefined;
  const entries = raw
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");
  if (entries.length === 0) return undefined;
  const normalized: string[] = [];
  for (const entry of entries) {
    const origin = normalizeOrigin(entry);
    if (origin === null) {
      throw new Error(`ALLOWED_ORIGINS entry "${entry}" is not a valid origin`);
    }
    if (!normalized.includes(origin)) normalized.push(origin);
  }
  return normalized;
}

/**
 * When an allowlist is configured (even an explicit empty list, though
 * `parseAllowedOrigins` maps blank to undefined), every upgrade must present
 * a listed Origin header. Missing Origin is rejected too: browsers always send
 * it, and non-browser clients have no reason to bypass the allowlist.
 */
export function isOriginAllowed(
  origin: string | undefined,
  allowed: readonly string[] | undefined,
): boolean {
  if (allowed === undefined) return true;
  if (origin === undefined || origin.trim() === "") return false;
  const normalized = normalizeOrigin(origin);
  return normalized !== null && allowed.includes(normalized);
}

function parseEnvInt(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
  fallback: number,
  options: { readonly min: number; readonly max?: number },
): number {
  const raw = env[name];
  if (raw === undefined) return fallback;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return fallback;
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value)) return fallback;
  if (value < options.min) return fallback;
  if (options.max !== undefined && value > options.max) return fallback;
  return value;
}

function parseEnvFloat(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
  fallback: number,
  options: { readonly min: number; readonly max?: number },
): number {
  const raw = env[name];
  if (raw === undefined) return fallback;
  const trimmed = raw.trim();
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return fallback;
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return fallback;
  if (value < options.min) return fallback;
  if (options.max !== undefined && value > options.max) return fallback;
  return value;
}

function parseOptionalRate(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
): number | null {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") return null;
  const value = Number(raw.trim());
  if (!Number.isFinite(value) || value < 0 || value > 1) return null;
  return value;
}

/** Parses the proxy IP header; unknown values fail fast instead of weakening limits. */
export function parseClientIpHeader(raw: string | undefined): ClientIpHeader {
  const trimmed = raw?.trim().toLowerCase();
  if (trimmed === undefined || trimmed === "") return DEFAULT_ONLINE_CONFIG.clientIpHeader;
  if (trimmed === "x-forwarded-for" || trimmed === "fly-client-ip") return trimmed;
  throw new Error(
    `ONLINE_CLIENT_IP_HEADER "${raw}" is not supported (use x-forwarded-for or fly-client-ip)`,
  );
}

function parseEnvBool(raw: string | undefined): boolean {
  if (raw === undefined) return false;
  const normalized = raw.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes" || normalized === "on";
}

function parsePlannerMode(raw: string | undefined): OnlineServerConfig["personaPlanner"] {
  if (raw?.trim().toLowerCase() === "people") return "people";
  return parseEnvBool(raw) ? "all" : "off";
}

/** Reads the transport/hardening config from env, falling back on malformed values. */
export function loadOnlineConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): OnlineServerConfig {
  const defaults = DEFAULT_ONLINE_CONFIG;
  const host = env.ONLINE_HOST?.trim();
  return {
    port: parseEnvInt(env, "ONLINE_PORT", defaults.port, { min: 0, max: 65535 }),
    host: host === undefined || host === "" ? defaults.host : host,
    allowedOrigins: parseAllowedOrigins(env.ALLOWED_ORIGINS),
    maxConnections: parseEnvInt(env, "MAX_CONNECTIONS", defaults.maxConnections, { min: 1 }),
    maxConnectionsPerIp: parseEnvInt(env, "MAX_CONNECTIONS_PER_IP", defaults.maxConnectionsPerIp, {
      min: 1,
    }),
    maxRoomsPerIp: parseEnvInt(env, "MAX_ROOMS_PER_IP", defaults.maxRoomsPerIp, { min: 1 }),
    trustProxy: parseEnvBool(env.ONLINE_TRUST_PROXY),
    clientIpHeader: parseClientIpHeader(env.ONLINE_CLIENT_IP_HEADER),
    rateLimit: {
      maxMessages: parseEnvInt(env, "ONLINE_RATE_LIMIT_MAX", defaults.rateLimit.maxMessages, {
        min: 1,
      }),
      windowMs: parseEnvInt(env, "ONLINE_RATE_LIMIT_WINDOW_MS", defaults.rateLimit.windowMs, {
        min: 1,
      }),
    },
    actionRateLimit: {
      maxActions: parseEnvInt(
        env,
        "ONLINE_ACTION_RATE_LIMIT_MAX",
        defaults.actionRateLimit.maxActions,
        { min: 1 },
      ),
      windowMs: parseEnvInt(
        env,
        "ONLINE_ACTION_RATE_LIMIT_WINDOW_MS",
        defaults.actionRateLimit.windowMs,
        { min: 1 },
      ),
    },
    handshakeTimeoutMs: parseEnvInt(
      env,
      "ONLINE_HANDSHAKE_TIMEOUT_MS",
      defaults.handshakeTimeoutMs,
      { min: 0 },
    ),
    heartbeatIntervalMs: parseEnvInt(
      env,
      "ONLINE_HEARTBEAT_INTERVAL_MS",
      defaults.heartbeatIntervalMs,
      { min: 0 },
    ),
    maxBufferedBytes: parseEnvInt(env, "ONLINE_MAX_BUFFERED_BYTES", defaults.maxBufferedBytes, {
      min: MAX_SERVER_MESSAGE_BYTES,
    }),
    httpKeepAliveTimeoutMs: parseEnvInt(
      env,
      "ONLINE_HTTP_KEEP_ALIVE_TIMEOUT_MS",
      defaults.httpKeepAliveTimeoutMs,
      { min: 0 },
    ),
    httpHeadersTimeoutMs: parseEnvInt(
      env,
      "ONLINE_HTTP_HEADERS_TIMEOUT_MS",
      defaults.httpHeadersTimeoutMs,
      { min: 0 },
    ),
    httpRequestTimeoutMs: parseEnvInt(
      env,
      "ONLINE_HTTP_REQUEST_TIMEOUT_MS",
      defaults.httpRequestTimeoutMs,
      { min: 0 },
    ),
    actionTimeoutMs: parseEnvInt(env, "ONLINE_ACTION_TIMEOUT_MS", defaults.actionTimeoutMs, {
      min: 0,
    }),
    disconnectGraceMs: parseEnvInt(env, "ONLINE_DISCONNECT_GRACE_MS", defaults.disconnectGraceMs, {
      min: 0,
    }),
    seriesSideboardMs: parseEnvInt(env, "ONLINE_SIDEBOARD_MS", defaults.seriesSideboardMs, {
      min: 0,
    }),
    finishedRoomTtlMs: parseEnvInt(env, "ONLINE_FINISHED_ROOM_TTL_MS", defaults.finishedRoomTtlMs, {
      min: 0,
    }),
    abandonedRoomTtlMs: parseEnvInt(
      env,
      "ONLINE_ABANDONED_ROOM_TTL_MS",
      defaults.abandonedRoomTtlMs,
      { min: 0 },
    ),
    sweepIntervalMs: parseEnvInt(env, "ONLINE_SWEEP_INTERVAL_MS", defaults.sweepIntervalMs, {
      min: 0,
    }),
    shutdownTimeoutMs: parseEnvInt(env, "ONLINE_SHUTDOWN_TIMEOUT_MS", defaults.shutdownTimeoutMs, {
      min: 1,
    }),
    rankedBestOf3: parseEnvBool(env.ONLINE_RANKED_BO3),
    personasEnabled: parseEnvBool(env.ONLINE_PERSONAS),
    personaMaxMatches: parseEnvInt(env, "ONLINE_PERSONA_MAX_MATCHES", defaults.personaMaxMatches, {
      min: 0,
    }),
    personaTables: parseEnvInt(env, "ONLINE_PERSONA_TABLES", defaults.personaTables, { min: 0 }),
    personaRanked: parseEnvBool(env.ONLINE_PERSONA_RANKED),
    personaPauseTables:
      (env.ONLINE_PERSONA_PAUSE_TABLES?.trim() ?? "") === ""
        ? defaults.personaPauseTables
        : parseEnvBool(env.ONLINE_PERSONA_PAUSE_TABLES),
    personaPlanner: parsePlannerMode(env.ONLINE_PERSONA_PLANNER),
    personaPlannerBudget: parseEnvInt(
      env,
      "ONLINE_PERSONA_PLANNER_BUDGET",
      defaults.personaPlannerBudget,
      { min: 1 },
    ),
    personaMaxSearches: parseEnvInt(
      env,
      "ONLINE_PERSONA_MAX_SEARCHES",
      defaults.personaMaxSearches,
      { min: 0 },
    ),
    ...personaWaitRange(env, defaults),
    personaTurnTimeScale: parseEnvFloat(
      env,
      "ONLINE_PERSONA_TURN_TIME_SCALE",
      defaults.personaTurnTimeScale,
      { min: 0 },
    ),
    personaTableTimeScale: parseEnvFloat(
      env,
      "ONLINE_PERSONA_TABLE_TIME_SCALE",
      defaults.personaTableTimeScale,
      { min: 0 },
    ),
    personaRematchRefuseRate: parseOptionalRate(env, "ONLINE_PERSONA_REMATCH_REFUSE_RATE"),
  };
}

function personaWaitRange(
  env: Readonly<Record<string, string | undefined>>,
  defaults: OnlineServerConfig,
): { readonly personaWaitMinMs: number; readonly personaWaitMaxMs: number } {
  const minRaw = parseEnvInt(env, "ONLINE_PERSONA_WAIT_MIN_MS", defaults.personaWaitMinMs, {
    min: 0,
  });
  const maxRaw = parseEnvInt(env, "ONLINE_PERSONA_WAIT_MAX_MS", defaults.personaWaitMaxMs, {
    min: 0,
  });
  if (minRaw > maxRaw) {
    return {
      personaWaitMinMs: defaults.personaWaitMinMs,
      personaWaitMaxMs: defaults.personaWaitMaxMs,
    };
  }
  return { personaWaitMinMs: minRaw, personaWaitMaxMs: maxRaw };
}
