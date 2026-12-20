/**
 * Configuração de conexão com Postgres para os alvos de produção (#1001):
 * Supabase (runtime no Vercel/Fly) e Postgres local/túnel. É pura (sem
 * `server-only`, sem driver) para os testes validarem pooler, SSL e URL de
 * migrations sem abrir conexão.
 */

export type DatabasePurpose = "app" | "online" | "migrations";

export interface DatabaseUrlInfo {
  readonly host: string;
  readonly port: number;
  /** Porta 6543 do Supabase ou `?pgbouncer=true`: exige `prepare: false`. */
  readonly transactionPooler: boolean;
  /** Qualquer pooler do Supabase (transaction 6543 ou session 5432). */
  readonly pooler: boolean;
  readonly supabase: boolean;
}

export interface PostgresClientOptions {
  readonly prepare: false;
  readonly max: number;
  readonly idle_timeout: number;
  readonly connect_timeout: number;
  /** Hard client-side cap for a query (seconds): cancels/destroys a hung pooler connection. */
  readonly query_timeout: number;
  /** Hard cap for waiting on a busy pool (seconds), so a stuck query never queues forever. */
  readonly queue_timeout: number;
  /** Seconds to wait for the server to cancel a timed-out query before closing its socket. */
  readonly cancel_timeout: number;
  /** Recycles long-lived connections (seconds). */
  readonly max_lifetime: number;
  /** Server-side statement timeout for direct/local connections (ignored by some poolers). */
  readonly connection: { readonly statement_timeout: number };
  /** Só é definido quando a URL não traz `sslmode`; senão o postgres.js lê a URL. */
  readonly ssl?: "require";
}

/** Seconds for each hard bound shared by the app and online Postgres clients. */
export const DB_CONNECT_TIMEOUT_SECONDS = 4;
export const DB_QUERY_TIMEOUT_SECONDS = 2;
export const DB_QUEUE_TIMEOUT_SECONDS = 4;
export const DB_CANCEL_TIMEOUT_SECONDS = 1;
export const DB_MAX_LIFETIME_SECONDS = 300;
export const DB_STATEMENT_TIMEOUT_MS = DB_QUERY_TIMEOUT_SECONDS * 1000;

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

function envIsServerless(env: Readonly<Record<string, string | undefined>>): boolean {
  return nonEmpty(env.VERCEL) !== undefined || nonEmpty(env.AWS_LAMBDA_FUNCTION_NAME) !== undefined;
}

/**
 * Options for `postgres(url, options)`:
 * - always `prepare: false` (transaction pooler 6543/pgbouncer refuses named statements);
 * - one connection per serverless instance and a small pool on the transaction pooler;
 * - hard query/queue/connect timeouts + short cancel timeout: a stale warm connection or a
 *   stalled pooler rejects instead of hanging the whole serverless instance indefinitely;
 * - TLS for Supabase hosts when the URL does not already set `sslmode` (local/tunnel
 *   hosts stay non-TLS, preserving dev behavior).
 */
export function postgresClientOptions(
  raw: string,
  options: {
    readonly purpose?: "app" | "online";
    readonly env?: Readonly<Record<string, string | undefined>>;
  } = {},
): PostgresClientOptions {
  const purpose = options.purpose ?? "app";
  const env = options.env ?? process.env;
  const info = inspectDatabaseUrl(raw);
  const max =
    purpose === "online"
      ? info.pooler || info.transactionPooler
        ? 5
        : 10
      : envIsServerless(env) || info.pooler || info.transactionPooler
        ? 1
        : 10;

  const url = new URL(raw.trim());
  const hasExplicitSslMode = (url.searchParams.get("sslmode")?.trim() ?? "") !== "";
  const ssl =
    !hasExplicitSslMode && info.supabase && !isLoopbackHost(info.host) ? "require" : undefined;

  return {
    prepare: false,
    max,
    idle_timeout: 20,
    connect_timeout: DB_CONNECT_TIMEOUT_SECONDS,
    query_timeout: DB_QUERY_TIMEOUT_SECONDS,
    queue_timeout: DB_QUEUE_TIMEOUT_SECONDS,
    cancel_timeout: DB_CANCEL_TIMEOUT_SECONDS,
    max_lifetime: DB_MAX_LIFETIME_SECONDS,
    connection: { statement_timeout: DB_STATEMENT_TIMEOUT_MS },
    ...(ssl === undefined ? {} : { ssl }),
  };
}

/**
 * Connection string for a purpose. Migrations/scripts use `DIRECT_DATABASE_URL`
 * (Supabase direct 5432) and fall back to `DATABASE_URL`; runtime always uses
 * `DATABASE_URL` (the pooler in production).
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
