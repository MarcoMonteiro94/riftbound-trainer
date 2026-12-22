/**
 * `pnpm db:migrate` (#1238): aplica `supabase/migrations` com `pg` Pool +
 * `drizzle-orm/node-postgres/migrator` usando a mesma política de TLS do app
 * (`pgMigrationPoolOptions`): em hosts remotos o `sslmode=require` da URL
 * documentada do Supabase é removido e o TLS usa a CA própria do Supabase; no
 * Postgres local/CI continua sem TLS. Diferente do `drizzle-kit migrate`, o
 * erro de conexão aparece no log (sanitizado, sem a URL/senha) e sai com código 1.
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { databaseUrlFor, pgMigrationPoolOptions } from "../../src/lib/db/connection";
import { sanitizeError } from "./check-deploy";

export type DbMigrateFunction = (rawUrl: string, migrationsFolder: string) => Promise<void>;

export interface RunDbMigrateDeps {
  readonly migrate?: DbMigrateFunction;
  readonly write?: (line: string) => void;
  readonly writeError?: (line: string) => void;
}

/** Junta a mensagem e a cadeia de `cause` (drizzle embrulha o erro do `pg`), redigindo segredos. */
export function formatMigrationError(error: unknown): string {
  const messages: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current !== undefined && current !== null; depth += 1) {
    const message = sanitizeError(current);
    if (message !== "" && !messages.includes(message)) messages.push(message);
    if (typeof current !== "object" || !("cause" in current)) break;
    current = (current as { readonly cause?: unknown }).cause;
  }
  return messages.length === 0 ? "unknown error" : messages.join(": ");
}

export async function migrateDatabase(rawUrl: string, migrationsFolder: string): Promise<void> {
  const pool = new Pool(pgMigrationPoolOptions(rawUrl));
  pool.on("error", () => {});
  try {
    await migrate(drizzle(pool), { migrationsFolder });
  } finally {
    await pool.end().catch(() => {});
  }
}

export async function runDbMigrate(
  env: Readonly<Record<string, string | undefined>>,
  migrationsFolder: string,
  deps: RunDbMigrateDeps = {},
): Promise<number> {
  const write = deps.write ?? ((line: string) => console.log(line));
  const writeError = deps.writeError ?? ((line: string) => console.error(line));
  const databaseUrl = databaseUrlFor(env, "migrations");
  if (databaseUrl === undefined) {
    writeError("db:migrate: DIRECT_DATABASE_URL or DATABASE_URL is not set");
    return 1;
  }
  try {
    await (deps.migrate ?? migrateDatabase)(databaseUrl, migrationsFolder);
  } catch (error) {
    writeError(`db:migrate: migration failed: ${formatMigrationError(error)}`);
    return 1;
  }
  write("db:migrate: migrations applied");
  return 0;
}

async function main(): Promise<number> {
  config({ path: ".env.local", quiet: true });
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  return runDbMigrate(process.env, path.join(root, "supabase/migrations"));
}

if (
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  void main().then((code) => {
    process.exitCode = code;
  });
}
