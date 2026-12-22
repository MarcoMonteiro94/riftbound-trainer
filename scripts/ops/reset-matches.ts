/**
 * `pnpm reset:matches -- --personas|--all [--allow-production]` (#1316).
 * Apaga só partidas de personas ou todas, conforme pedido; em produção só com
 * o OK do Marco (exige `--allow-production` e host fora de loopback).
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { pgMigrationPoolOptions } from "../../src/lib/db/connection";
import {
  assertResetMatchTarget,
  parseResetMatchArgs,
  resetMatches,
} from "../../src/lib/db/reset-matches";

async function main(): Promise<number> {
  config({ path: ".env.local", quiet: true });
  const args = parseResetMatchArgs(process.argv.slice(2));
  const url = assertResetMatchTarget(process.env.DATABASE_URL, {
    allowProduction: args.allowProduction,
  });
  const pool = new Pool(pgMigrationPoolOptions(url));
  pool.on("error", () => {});
  try {
    const result = await resetMatches(drizzle(pool), args.mode);
    console.log(
      `reset:matches (${result.mode}): removed ${result.matchHistoryDeleted} match_history, ${result.rankedMatchesDeleted} ranked_matches and ${result.rankedProfilesDeleted} ranked_profiles`,
    );
    if (result.mode === "personas") {
      console.log(
        "reset:matches (personas): human ranked_profiles were kept; points earned or lost against personas are not recalculated",
      );
    }
    return 0;
  } finally {
    await pool.end().catch(() => {});
  }
}

if (
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    });
}
