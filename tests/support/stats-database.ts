/**
 * Guarda dos testes/seed de estatísticas (S5, #1049): só banco local/CI.
 * Nunca aceita hosts Supabase/produção (pooler, db.<ref>.supabase.co etc.) nem
 * qualquer host fora de loopback; assim um `DATABASE_URL` de produção vazado
 * no ambiente aborta o teste em vez de poluir dados reais.
 */

export interface StatsTestDatabase {
  readonly url: string;
  readonly host: string;
}

const PRODUCTION_HOST = /(^|\.)supabase\.(co|com)$|(^|\.)pooler\.supabase\.com$/i;
const POSTGRES_PROTOCOL = new Set(["postgres:", "postgresql:"]);

function normalizeHost(host: string): string {
  return host.toLowerCase().replace(/^\[|\]$/g, "");
}

/** Loopback IPv4/IPv6 or `localhost`: the only hosts stats tests may write to. */
export function isStatsLocalHost(host: string): boolean {
  const normalized = normalizeHost(host);
  return (
    normalized === "localhost" ||
    normalized === "::1" ||
    normalized === "127.0.0.1" ||
    normalized.startsWith("127.")
  );
}

/** Supabase/production-looking hosts always abort, even before the loopback check. */
export function isProductionDatabaseHost(host: string): boolean {
  const normalized = normalizeHost(host);
  return (
    PRODUCTION_HOST.test(normalized) ||
    normalized.includes("supabase") ||
    normalized.endsWith(".neon.tech") ||
    normalized.endsWith(".render.com")
  );
}

function parseDatabaseUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("DATABASE_URL is not a valid Postgres URL: stats tests were not started.");
  }
  if (!POSTGRES_PROTOCOL.has(url.protocol)) {
    throw new Error(
      `DATABASE_URL must use postgres:// or postgresql:// (got ${url.protocol}): stats tests were not started.`,
    );
  }
  return url;
}

/**
 * Validates that `raw` points at a local/CI Postgres and returns it. Throws a
 * clear error when it looks like production/Supabase, is not loopback or when
 * `NODE_ENV` is `production`; callers must not catch and continue.
 */
export function assertStatsTestDatabase(
  raw: string | undefined,
  env: Readonly<Record<string, string | undefined>> = process.env,
): StatsTestDatabase {
  const trimmed = raw?.trim() ?? "";
  if (trimmed === "") {
    throw new Error(
      "DATABASE_URL is not set: stats tests/seed need a local test Postgres (never production).",
    );
  }
  if (env.NODE_ENV === "production") {
    throw new Error("Refusing to seed stats test data with NODE_ENV=production.");
  }
  const url = parseDatabaseUrl(trimmed);
  const host = normalizeHost(url.hostname);
  if (isProductionDatabaseHost(host)) {
    throw new Error(
      `Refusing to seed stats test data against production/Supabase host "${host}". Use a local/CI Postgres.`,
    );
  }
  if (!isStatsLocalHost(host)) {
    throw new Error(
      `Refusing to seed stats test data against non-local host "${host}". Use a local/CI Postgres; production is never a test target.`,
    );
  }
  return { url: trimmed, host };
}

/**
 * For specs that skip when no database is configured: missing `DATABASE_URL`
 * returns `null`, but a configured production/non-local URL still aborts.
 */
export function optionalLocalStatsDatabase(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string | null {
  const raw = env.DATABASE_URL?.trim() ?? "";
  if (raw === "") return null;
  return assertStatsTestDatabase(raw, env).url;
}
