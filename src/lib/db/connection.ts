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
  /** Só é definido quando a URL não traz `sslmode`; senão o postgres.js lê a URL. */
  readonly ssl?: "require";
}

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
    connect_timeout: 10,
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
