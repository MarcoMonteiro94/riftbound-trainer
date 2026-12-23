/**
 * `tsx scripts/ops/backfill-replays.ts [--apply] [--engine-version <sha>] [--allow-production]`
 * (#1440): guarda os passos prontos das partidas gravadas sem eles. Refaz cada
 * uma com o código DESTE checkout, então roda a partir da versão em que foi
 * jogada, e só grava quando definições, checkpoints e estado final conferem.
 * Sem `--apply` é simulação. Passo a passo em `docs/replay-backfill.md`; a
 * produção é do operador, com o OK do Marco.
 *
 * SQL direto e poucos imports de propósito: este arquivo e os de que depende
 * são copiados por cima de um checkout antigo.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { Pool } from "pg";
import { pgMigrationPoolOptions } from "../../src/lib/db/connection";
import { encodeFrozenReplay } from "../../src/lib/db/frozen-replay-codec";
import { assertDatabaseTarget } from "../../src/lib/db/target-guard";
import { hashValue } from "../../src/lib/sim/engine/hash";
import { replayDefinitions } from "../../src/lib/sim/replay/definitions";
import { matchReplaySchema } from "../../src/lib/sim/replay/format";
import { freezeReplay } from "../../src/lib/sim/replay/freeze";

export interface BackfillOptions {
  readonly apply: boolean;
  /** Só as partidas gravadas por esta versão do servidor. */
  readonly engineVersion?: string;
  readonly log?: (line: string) => void;
}

export interface BackfillResult {
  readonly pending: number;
  /** Conferem (gravadas com `--apply`). */
  readonly ready: number;
  readonly skipped: number;
}

interface Queryable {
  query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

export async function backfillReplays(
  db: Queryable,
  { apply, engineVersion, log = () => {} }: BackfillOptions,
): Promise<BackfillResult> {
  const { rows: ids } = await db.query(
    `select match_id from match_replays
     where frozen_steps is null and ($1::text is null or engine_version = $1)
     order by created_at`,
    [engineVersion ?? null],
  );
  let ready = 0;
  let skipped = 0;
  for (const { match_id: matchId } of ids) {
    const skip = (reason: string) => {
      skipped += 1;
      log(`skip ${String(matchId)}: ${reason}`);
    };
    const {
      rows: [row],
    } = await db.query(
      `select format_version as v, config, players, deck_lists as "deckLists", cosmetics,
         card_arts as "cardArts", intents, defs_hash as "defsHash", final_hash as "finalHash",
         engine_version as "engineVersion", checkpoints
       from match_replays where match_id = $1`,
      [matchId],
    );
    const parsed = matchReplaySchema.safeParse(row);
    if (!parsed.success) {
      skip("unreadable record");
      continue;
    }
    try {
      const replay = parsed.data;
      const defs = replayDefinitions(replay.config);
      if (hashValue(defs) !== replay.defsHash) {
        skip(`card definitions differ (recorded by ${replay.engineVersion})`);
        continue;
      }
      const frozen = await freezeReplay(replay, defs);
      if (frozen === null) {
        skip(`checkpoints differ (recorded by ${replay.engineVersion})`);
        continue;
      }
      const bytes = await encodeFrozenReplay(frozen);
      if (apply) {
        await db.query(
          `update match_replays set frozen_steps = $2 where match_id = $1 and frozen_steps is null`,
          [matchId, bytes],
        );
      }
      ready += 1;
      log(
        `${apply ? "stored" : "would store"} ${String(matchId)}: ${frozen.steps.length} steps, ${bytes.length} bytes`,
      );
    } catch (error) {
      skip(error instanceof Error ? error.message : "replay failed");
    }
  }
  return { pending: ids.length, ready, skipped };
}

async function main(): Promise<number> {
  config({ path: ".env.local", quiet: true });
  const argv = process.argv.slice(2).filter((arg) => arg !== "--");
  const flag = (name: string) => argv.includes(name);
  const versionAt = argv.indexOf("--engine-version");
  const engineVersion = versionAt < 0 ? undefined : argv[versionAt + 1];
  if (versionAt >= 0 && !engineVersion) throw new Error("--engine-version needs a commit SHA");
  const unknown = argv.filter(
    (arg, index) =>
      !["--apply", "--allow-production", "--engine-version"].includes(arg) &&
      !(versionAt >= 0 && index === versionAt + 1),
  );
  if (unknown.length > 0) throw new Error(`Unknown argument: ${unknown.join(" ")}`);
  const url = assertDatabaseTarget(process.env.DATABASE_URL, {
    allowProduction: flag("--allow-production"),
    refusalMessage: "Refusing a non-local database without --allow-production",
  });
  const pool = new Pool(pgMigrationPoolOptions(url));
  pool.on("error", () => {});
  try {
    const apply = flag("--apply");
    const result = await backfillReplays(pool, { apply, engineVersion, log: console.log });
    console.log(
      `backfill:replays (${apply ? "apply" : "dry run"}): ${result.pending} without steps, ${result.ready} ${apply ? "stored" : "ready"}, ${result.skipped} skipped`,
    );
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
