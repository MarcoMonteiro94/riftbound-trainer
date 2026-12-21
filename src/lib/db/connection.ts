/**
 * Configuração de conexão com Postgres para os alvos de produção (#1001) e o
 * cliente do app (#1135): Supabase (runtime no Vercel/Fly) e Postgres
 * local/túnel. É pura (sem `server-only`, sem driver) para os testes
 * validarem pooler, SSL, timeouts e URL de migrations sem abrir conexão.
 *
 * O app usa `pg` Pool + `drizzle-orm/node-postgres` (padrão do PrizeCard): ele
 * manda Parse+Bind+Describe+Execute+Sync num único write, sem os dois round
 * trips do `postgres.js` com `prepare:false` que penduravam no Supavisor
 * transaction pooler (#1109/#1111/#1133).
 */

export type DatabasePurpose = "app" | "online" | "migrations";

export interface DatabaseUrlInfo {
  readonly host: string;
  readonly port: number;
  /** Porta 6543 do Supabase ou `?pgbouncer=true`: pooler de transação. */
  readonly transactionPooler: boolean;
  /** Qualquer pooler do Supabase (transaction 6543 ou session 5432). */
  readonly pooler: boolean;
  readonly supabase: boolean;
}

export interface PgPoolOptions {
  readonly connectionString: string;
  readonly max: number;
  readonly connectionTimeoutMillis: number;
  /** Hard cap for a single query; a timed-out query rejects and the socket is discarded. */
  readonly query_timeout: number;
  readonly idleTimeoutMillis: number;
  /** Recycles long-lived connections (seconds). */
  readonly maxLifetimeSeconds: number;
  readonly keepAlive: boolean;
  /** Remote Supabase terminates TLS with its own CA; local/tunnel stays without TLS. */
  readonly ssl?: { readonly rejectUnauthorized: boolean };
}

/** Hard bounds shared by the app and online Postgres pools (PrizeCard pattern). */
export const DB_POOL_MAX = 10;
export const DB_ONLINE_POOLER_MAX = 5;
export const DB_CONNECT_TIMEOUT_MS = 10_000;
export const DB_QUERY_TIMEOUT_MS = 20_000;
export const DB_IDLE_TIMEOUT_MS = 10_000;
export const DB_MAX_LIFETIME_SECONDS = 60 * 30;

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed === "" ? undefined : trimmed;
}

function isSupabaseHost(host: string): boolean {
  return /(^|\.)supabase\.(co|com)$/i.test(host);
}

function isPoolerHost(host: string): boolean {
  return /\.pooler\.supabase\.com$/i.test(host);
}

function isLoopbackHost(host: string): boolean {
  const normalized = host.toLowerCase().replace(/^\[|\]$/g, "");
  return (
    normalized === "localhost" ||
    normalized === "::1" ||
    normalized === "127.0.0.1" ||
    normalized.startsWith("127.")
  );
}

/** Parses a Postgres connection URL into the pooler/SSL facts the clients need. */
export function inspectDatabaseUrl(raw: string): DatabaseUrlInfo {
  const trimmed = raw.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error("DATABASE_URL is not a valid Postgres URL");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error("DATABASE_URL is not a valid Postgres URL");
  }
  const host = url.hostname.toLowerCase();
  const port = url.port === "" ? 5432 : Number(url.port);
  const hostPooler = isPoolerHost(host);
  const pgbouncer = url.searchParams.get("pgbouncer")?.toLowerCase() === "true";
  const transactionPooler = pgbouncer || port === 6543;
  return {
    host,
    port,
    transactionPooler,
    pooler: hostPooler || transactionPooler,
    supabase: isSupabaseHost(host),
  };
}

/**
 * Runtime URL for the Supabase Supavisor transaction pooler (6543), even when
 * the secret names the session port 5432 on a pooler hostname. Local/tunnel
 * hosts keep their host, port and protocol untouched.
 */
export function normalizeRuntimeDatabaseUrl(raw: string): string {
  const info = inspectDatabaseUrl(raw);
  const url = new URL(raw.trim());
  if (isPoolerHost(info.host) && info.port !== 6543) url.port = "6543";
  if (!isLoopbackHost(info.host)) url.searchParams.delete("sslmode");
  return url.toString();
}

/**
 * Options for `new Pool(...)` (`pg`):
 * - remote hosts always connect to the Supavisor transaction pooler on 6543;
 * - `max: 10` (the pool serves concurrent reads; postgres.js `max: 1` was the
 *   workaround that created the 4s timeouts);
 * - hard connect/query/idle bounds and `maxLifetimeSeconds: 30m`;
 * - `keepAlive: true` so idle sockets survive pooler/NAT reaping;
 * - TLS with `rejectUnauthorized: false` on remote hosts (Supabase's own CA is
 *   not in Node's bundle), never on local/tunnel hosts.
 */
export function pgPoolOptions(
  raw: string,
  options: {
    readonly purpose?: "app" | "online";
    readonly env?: Readonly<Record<string, string | undefined>>;
  } = {},
): PgPoolOptions {
  const purpose = options.purpose ?? "app";
  const info = inspectDatabaseUrl(raw);
  const connectionString = normalizeRuntimeDatabaseUrl(raw);
  const pooler = info.pooler || info.transactionPooler;
  const max = purpose === "online" && pooler ? DB_ONLINE_POOLER_MAX : DB_POOL_MAX;
  const ssl = isLoopbackHost(info.host) ? undefined : { rejectUnauthorized: false };
  return {
    connectionString,
    max,
    connectionTimeoutMillis: DB_CONNECT_TIMEOUT_MS,
    query_timeout: DB_QUERY_TIMEOUT_MS,
    idleTimeoutMillis: DB_IDLE_TIMEOUT_MS,
    maxLifetimeSeconds: DB_MAX_LIFETIME_SECONDS,
    keepAlive: true,
    ...(ssl === undefined ? {} : { ssl }),
  };
}

/**
 * Connection string for a purpose. Migrations/scripts use `DIRECT_DATABASE_URL`
 * (Supabase session pooler 5432) and fall back to `DATABASE_URL`; runtime
 * always uses `DATABASE_URL` (the transaction pooler in production).
 */
export function databaseUrlFor(
  env: Readonly<Record<string, string | undefined>>,
  purpose: DatabasePurpose,
): string | undefined {
  if (purpose === "migrations") {
    return nonEmpty(env.DIRECT_DATABASE_URL) ?? nonEmpty(env.DATABASE_URL);
  }
  return nonEmpty(env.DATABASE_URL);
}
