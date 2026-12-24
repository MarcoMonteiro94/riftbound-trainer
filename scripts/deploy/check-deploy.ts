/**
 * Checagem somente-leitura do deploy online (#1229): compara as migrations
 * versionadas em `supabase/migrations/meta/_journal.json` com o que já está em
 * `drizzle.__drizzle_migrations` no Postgres e compara o SHA reportado por
 * `GET /version` do servidor WS com o SHA da main. Considera o WS atrasado só
 * quando mudou código que entra no bundle do servidor.
 *
 * Saída: 0 = tudo em dia; 1 = há atraso (migration ou WS); 2 = erro de
 * conexão/ambiente. Nunca imprime segredos nem altera o banco.
 */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { z } from "zod";
import { databaseUrlFor, pgMigrationPoolOptions } from "../../src/lib/db/connection";

export interface JournalEntry {
  readonly idx: number;
  readonly tag: string;
  readonly when: number;
}

export interface MigrationComparison {
  readonly total: number;
  readonly applied: number;
  readonly missing: readonly JournalEntry[];
}

export interface WsComparison {
  readonly status: "current" | "behind" | "unknown";
  readonly wsVersion: string;
  readonly mainSha: string;
  readonly changedServerFiles: readonly string[];
  readonly changedFilesKnown: boolean;
  readonly differs: boolean;
}

export interface DeployCheckReport {
  readonly migrations: MigrationComparison;
  readonly ws: WsComparison;
  readonly upToDate: boolean;
}

export interface DeployCheckResult {
  readonly exitCode: 0 | 1 | 2;
  readonly report?: DeployCheckReport;
  readonly error?: string;
}

export interface DeployCheckDeps {
  readonly journal: readonly JournalEntry[];
  readonly mainSha: string;
  readonly readAppliedMigrations: () => Promise<readonly number[]>;
  readonly fetchWsVersion: () => Promise<string>;
  readonly readChangedFiles: (
    wsVersion: string,
    mainSha: string,
  ) => Promise<readonly string[] | null>;
  readonly write: (line: string) => void;
  readonly writeError: (line: string) => void;
}

const journalSchema = z.object({
  entries: z.array(
    z.object({
      idx: z.number().int().nonnegative(),
      tag: z.string().min(1),
      when: z.number(),
    }),
  ),
});

const versionResponseSchema = z.object({ version: z.string() });

/** Code paths that are bundled into the online WS server (`online:build`). */
export const SERVER_CODE_PREFIXES = [
  "src/server/online/",
  "src/lib/sim/online/",
  "src/lib/sim/engine/",
  "src/lib/sim/scripts/",
  "src/lib/sim/cards/",
  "src/lib/sim/ai/",
  "src/lib/sim/replay/",
] as const;

export const SERVER_CODE_FILES = [
  "src/lib/beta-access.ts",
  "src/lib/cosmetics.ts",
  "src/lib/auth/user-metadata.ts",
  "src/lib/db/connection.ts",
  "src/lib/db/decks.ts",
  "src/lib/db/frozen-replay-codec.ts",
  "src/lib/db/history.ts",
  "src/lib/db/match-replays.ts",
  "src/lib/db/online.ts",
  "src/lib/db/persona-nicks.ts",
  "src/lib/db/persona-versions.ts",
  "src/lib/db/pool.ts",
  "src/lib/db/ranked.ts",
  "src/lib/db/schema-compat.ts",
  "src/lib/db/schema.ts",
  "src/lib/db/series.ts",
  // Os passos guardados do replay (#1440) são montados no servidor com o log e a mesa.
  "src/lib/sim/client/combat.ts",
  "src/lib/sim/client/log.ts",
  "src/lib/sim/client/seat-names.ts",
  "src/lib/sim/client/table-view.ts",
  "src/lib/sim/client/turn-number.ts",
  "scripts/deploy/build-online.ts",
  "Dockerfile.online",
  "package.json",
  "pnpm-lock.yaml",
] as const;

const SERVER_CODE_FILE_SET = new Set<string>(SERVER_CODE_FILES);

export function isServerCodePath(file: string): boolean {
  const normalized = file.replace(/\\/g, "/").replace(/^\.\//, "");
  return (
    SERVER_CODE_PREFIXES.some((prefix) => normalized.startsWith(prefix)) ||
    SERVER_CODE_FILE_SET.has(normalized)
  );
}

export function serverFilesChanged(files: readonly string[]): string[] {
  return [...new Set(files.filter(isServerCodePath))].sort();
}

export function parseJournal(raw: string): JournalEntry[] {
  const parsed = journalSchema.parse(JSON.parse(raw));
  return parsed.entries.map((entry) => ({
    idx: entry.idx,
    tag: entry.tag,
    when: entry.when,
  }));
}

export function compareMigrations(
  journal: readonly JournalEntry[],
  appliedWhen: readonly number[],
): MigrationComparison {
  const applied = new Set(appliedWhen);
  const missing = journal.filter((entry) => !applied.has(entry.when));
  return { total: journal.length, applied: journal.length - missing.length, missing };
}

export function compareWsVersion(input: {
  readonly wsVersion: string;
  readonly mainSha: string;
  readonly changedFiles: readonly string[] | null;
}): WsComparison {
  const wsVersion = input.wsVersion.trim().toLowerCase();
  const mainSha = input.mainSha.trim().toLowerCase();
  const base = { wsVersion, mainSha, changedServerFiles: [] as readonly string[] };
  if (wsVersion === "" || wsVersion === "unknown") {
    return { ...base, status: "unknown", changedFilesKnown: false, differs: false };
  }
  if (wsVersion === mainSha) {
    return { ...base, status: "current", changedFilesKnown: true, differs: false };
  }
  if (input.changedFiles === null) {
    return { ...base, status: "behind", changedFilesKnown: false, differs: true };
  }
  const changedServerFiles = serverFilesChanged(input.changedFiles);
  return {
    ...base,
    status: changedServerFiles.length === 0 ? "current" : "behind",
    changedServerFiles,
    changedFilesKnown: true,
    differs: true,
  };
}

export function redactSecrets(raw: string): string {
  return raw
    .replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, "postgres://<redacted>")
    .replace(/password\s*[=:]\s*[^\s,;]+/gi, "password=<redacted>")
    .replace(/token\s*[=:]\s*[^\s,;]+/gi, "token=<redacted>")
    .replace(/\s+/g, " ")
    .trim();
}

export function sanitizeError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const firstLine = raw.split(/\r?\n/, 1)[0] ?? "";
  return redactSecrets(firstLine) || "unknown error";
}

export function formatMissingMigrations(missing: readonly JournalEntry[]): string {
  return missing.map((entry) => entry.tag).join(", ");
}

function isUndefinedTable(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { readonly code?: unknown }).code === "42P01"
  );
}

/** Reads `drizzle.__drizzle_migrations` without writing (SELECT only). */
export async function readAppliedMigrationsFromDatabase(rawUrl: string): Promise<number[]> {
  const pool = new Pool({
    ...pgMigrationPoolOptions(rawUrl),
    query_timeout: 20_000,
  });
  pool.on("error", () => {});
  try {
    const result = await pool.query<{ created_at: string | number }>(
      'select created_at from "drizzle"."__drizzle_migrations" order by created_at asc',
    );
    return result.rows
      .map((row) => Number(row.created_at))
      .filter((value) => Number.isFinite(value));
  } catch (error) {
    if (isUndefinedTable(error)) return [];
    throw error;
  } finally {
    await pool.end().catch(() => {});
  }
}

/** Fetches the online server version; an old server without `/version` is `unknown`. */
export async function fetchOnlineVersion(
  wsUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const base = wsUrl.trim().replace(/\/+$/, "");
  const response = await fetchImpl(`${base}/version`, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 404) return "unknown";
  if (!response.ok) throw new Error(`GET /version returned HTTP ${response.status}`);
  const parsed = versionResponseSchema.parse(await response.json());
  const version = parsed.version.trim();
  return version === "" ? "unknown" : version;
}

export async function runDeployCheck(deps: DeployCheckDeps): Promise<DeployCheckResult> {
  let applied: readonly number[];
  try {
    applied = await deps.readAppliedMigrations();
  } catch (error) {
    const message = sanitizeError(error);
    deps.writeError(`deploy:check: database connection error: ${message}`);
    return { exitCode: 2, error: message };
  }
  const migrations = compareMigrations(deps.journal, applied);
  if (migrations.missing.length > 0) {
    deps.writeError(
      `deploy:check: missing migrations (${migrations.missing.length} of ${migrations.total}): ${formatMissingMigrations(migrations.missing)}`,
    );
  } else {
    deps.write(`deploy:check: migrations up to date (${migrations.total} of ${migrations.total})`);
  }

  let wsVersion: string;
  try {
    wsVersion = await deps.fetchWsVersion();
  } catch (error) {
    const message = sanitizeError(error);
    deps.writeError(`deploy:check: WS connection error: ${message}`);
    return {
      exitCode: 2,
      error: message,
      report: {
        migrations,
        ws: compareWsVersion({ wsVersion: "unknown", mainSha: deps.mainSha, changedFiles: null }),
        upToDate: false,
      },
    };
  }

  const normalizedMain = deps.mainSha.trim().toLowerCase();
  const normalizedWs = wsVersion.trim().toLowerCase();
  let changedFiles: readonly string[] | null = [];
  if (normalizedWs !== normalizedMain && normalizedWs !== "" && normalizedWs !== "unknown") {
    try {
      changedFiles = await deps.readChangedFiles(wsVersion.trim(), deps.mainSha.trim());
    } catch (error) {
      const message = sanitizeError(error);
      deps.writeError(`deploy:check: WS comparison error: ${message}`);
      return {
        exitCode: 2,
        error: message,
        report: {
          migrations,
          ws: compareWsVersion({ wsVersion, mainSha: deps.mainSha, changedFiles: null }),
          upToDate: false,
        },
      };
    }
  }
  const ws = compareWsVersion({ wsVersion, mainSha: deps.mainSha, changedFiles });
  let wsBehind = false;
  if (ws.status === "unknown") {
    deps.writeError(`deploy:check: WS version is unknown (main ${ws.mainSha})`);
    wsBehind = true;
  } else if (ws.status === "behind") {
    const detail = ws.changedFilesKnown
      ? `server files changed: ${ws.changedServerFiles.join(", ")}`
      : "could not determine changed files";
    deps.writeError(
      `deploy:check: WS is behind main: deployed ${ws.wsVersion}, main ${ws.mainSha} (${detail})`,
    );
    wsBehind = true;
  } else if (ws.differs) {
    deps.write(
      `deploy:check: WS is current for server code (deployed ${ws.wsVersion}, main ${ws.mainSha}; only non-server files differ)`,
    );
  } else {
    deps.write(`deploy:check: WS up to date (${ws.mainSha})`);
  }

  const upToDate = migrations.missing.length === 0 && !wsBehind;
  if (upToDate) deps.write("deploy:check: OK");
  else deps.writeError("deploy:check: drift detected");
  return { exitCode: upToDate ? 0 : 1, report: { migrations, ws, upToDate } };
}

function tryGit(root: string, args: readonly string[]): string | null {
  try {
    return execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch {
    return null;
  }
}

export function resolveMainSha(
  env: Readonly<Record<string, string | undefined>>,
  root: string,
): string {
  const explicit = env.DEPLOY_MAIN_SHA?.trim();
  const sha =
    explicit ||
    (() => {
      for (const ref of ["origin/main", "main"]) {
        const resolved = tryGit(root, ["rev-parse", "--verify", `${ref}^{commit}`]);
        if (resolved) return resolved;
      }
      return tryGit(root, ["rev-parse", "HEAD"]) ?? "";
    })();
  if (sha === "") throw new Error("could not determine main SHA (set DEPLOY_MAIN_SHA)");
  if (!/^[0-9a-f]{7,40}$/i.test(sha)) throw new Error("main SHA is not a commit SHA");
  return sha.toLowerCase();
}

function readChangedFilesFor(root: string) {
  return async (wsVersion: string, mainSha: string): Promise<readonly string[] | null> => {
    const output = tryGit(root, ["diff", "--name-only", wsVersion, mainSha]);
    if (output === null) return null;
    return output
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== "");
  };
}

async function main(): Promise<number> {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  try {
    const journal = parseJournal(
      readFileSync(path.join(root, "supabase/migrations/meta/_journal.json"), "utf8"),
    );
    const mainSha = resolveMainSha(process.env, root);
    const databaseUrl = databaseUrlFor(process.env, "migrations");
    if (databaseUrl === undefined) {
      console.error(
        "deploy:check: database connection error: DIRECT_DATABASE_URL or DATABASE_URL is not set",
      );
      return 2;
    }
    const wsUrl = process.env.DEPLOY_WS_URL?.trim() || "https://ws.riftbound.prizecard.app";
    const result = await runDeployCheck({
      journal,
      mainSha,
      readAppliedMigrations: () => readAppliedMigrationsFromDatabase(databaseUrl),
      fetchWsVersion: () => fetchOnlineVersion(wsUrl),
      readChangedFiles: readChangedFilesFor(root),
      write: (line) => console.log(line),
      writeError: (line) => console.error(line),
    });
    return result.exitCode;
  } catch (error) {
    console.error(`deploy:check: error: ${sanitizeError(error)}`);
    return 2;
  }
}

if (
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  void main().then((code) => {
    process.exitCode = code;
  });
}
