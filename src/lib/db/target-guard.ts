const PRODUCTION_HOST = /(^|\.)supabase\.(co|com)$|(^|\.)pooler\.supabase\.com$/i;

function isLoopbackHost(host: string): boolean {
  const normalized = host.toLowerCase().replace(/^\[|\]$/g, "");
  return (
    normalized === "localhost" ||
    normalized === "::1" ||
    normalized === "127.0.0.1" ||
    normalized.startsWith("127.")
  );
}

export interface DatabaseTargetGuardOptions {
  readonly allowProduction: boolean;
  readonly refusalMessage: string;
}

/** Local/CI roda direto; qualquer host fora de loopback exige o flag explícito. */
export function assertDatabaseTarget(
  rawUrl: string | undefined,
  options: DatabaseTargetGuardOptions,
): string {
  const trimmed = rawUrl?.trim() ?? "";
  if (trimmed === "") throw new Error("DATABASE_URL is not set");
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error("DATABASE_URL is not a valid Postgres URL");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error("DATABASE_URL must use postgres:// or postgresql://");
  }
  const host = url.hostname;
  if (PRODUCTION_HOST.test(host) || !isLoopbackHost(host)) {
    if (!options.allowProduction) {
      throw new Error(options.refusalMessage);
    }
  }
  return trimmed;
}
