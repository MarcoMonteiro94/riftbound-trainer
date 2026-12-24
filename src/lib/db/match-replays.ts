/**
 * Repositório dos replays (#1364) sobre `match_replays`. Recebe o `db` como
 * argumento (roda em `pnpm test:db`). Sem a migration 0018, gravar responde
 * `false` e ler responde `null`, sem erro (mesmo padrão de `schema-compat.ts`).
 * Os passos prontos (#1440, migration 0021) são gravados e lidos à parte: sem a
 * coluna, o replay continua sendo refeito pelas jogadas.
 */

import { eq, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { alias, pgTable } from "drizzle-orm/pg-core";
import { matchReplaySchema, type MatchReplay } from "../sim/replay/format";
import {
  pack,
  renameReaderReplay,
  replayForReader,
  type FrozenReplay,
  type Packed,
} from "../sim/replay/frozen";
import { decodeFrozenReplay, encodeFrozenReplay } from "./frozen-replay-codec";
import { matchHistory, matchReplayColumns, matchReplays, personas } from "./schema";
import { isMissingPersonaSchemaError } from "./schema-compat";

export type ReplayDb = NodePgDatabase<Record<string, unknown>>;

/** A tabela como na 0018: o insert e o select não podem citar `frozen_steps`. */
const replayRows = pgTable("match_replays", matchReplayColumns());

function isMissingStepsColumnError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && typeof current === "object" && current !== null; depth += 1) {
    const { code, message, cause } = current as {
      code?: unknown;
      message?: unknown;
      cause?: unknown;
    };
    if (code === "42703" && typeof message === "string" && message.includes("frozen_steps")) {
      return true;
    }
    current = cause;
  }
  return false;
}

/** Guarda os passos prontos de um replay já gravado; `false` sem a migration 0021. */
export async function recordReplaySteps(
  db: ReplayDb,
  matchId: string,
  frozen: FrozenReplay,
): Promise<boolean> {
  const frozenSteps = await encodeFrozenReplay(frozen);
  try {
    await db.update(matchReplays).set({ frozenSteps }).where(eq(matchReplays.matchId, matchId));
    return true;
  } catch (error) {
    if (isMissingReplayTableError(error) || isMissingStepsColumnError(error)) return false;
    throw error;
  }
}

/**
 * Os passos guardados para este leitor. Sem eles, ou se não der para ler,
 * `undefined`: o replay é refeito pelas jogadas.
 */
async function readReplaySteps(
  db: ReplayDb,
  matchId: string,
  viewer: "p1" | "p2",
  spectator: boolean,
  renames: ReadonlyMap<string, string>,
): Promise<Packed | undefined> {
  try {
    const [row] = await db
      .select({ frozenSteps: matchReplays.frozenSteps })
      .from(matchReplays)
      .where(eq(matchReplays.matchId, matchId));
    if (!row?.frozenSteps) return undefined;
    const frozen = await decodeFrozenReplay(row.frozenSteps);
    return pack(renameReaderReplay(replayForReader(frozen, viewer, spectator), renames));
  } catch (error) {
    if (!isMissingStepsColumnError(error)) {
      console.error("match_replay_steps_unreadable", {
        name: error instanceof Error ? error.name : "unknown",
      });
    }
    return undefined;
  }
}

/**
 * O nick atual das personas da partida, por assento (#1467): o replay mostra o
 * mesmo nome do histórico, não o gravado na época.
 */
async function personaSeatNicks(
  db: ReplayDb,
  matchId: string,
): Promise<Partial<Record<"p1" | "p2", string>>> {
  try {
    const p1 = alias(personas, "p1_persona");
    const p2 = alias(personas, "p2_persona");
    const [row] = await db
      .select({ p1: p1.nick, p2: p2.nick })
      .from(matchHistory)
      .leftJoin(p1, eq(p1.id, matchHistory.p1PersonaId))
      .leftJoin(p2, eq(p2.id, matchHistory.p2PersonaId))
      .where(eq(matchHistory.matchId, matchId));
    return {
      ...(row?.p1 ? { p1: row.p1 } : {}),
      ...(row?.p2 ? { p2: row.p2 } : {}),
    };
  } catch (error) {
    if (isMissingPersonaSchemaError(error)) return {};
    throw error;
  }
}

/** Nome gravado → nome atual, só dos assentos que mudaram. */
function seatRenames(
  stored: MatchReplay["players"],
  current: MatchReplay["players"],
): Map<string, string> {
  const renames = new Map<string, string>();
  for (const seat of ["p1", "p2"] as const) {
    const before = stored[seat];
    if (before === current[seat]) continue;
    // Com nomes iguais, a mesa gravada os distingue pelo assento.
    if (stored.p1 === stored.p2) {
      renames.set(`${before} (Player ${seat === "p1" ? 1 : 2})`, current[seat]);
    }
    renames.set(before, current[seat]);
  }
  return renames;
}

/** Partidas entre duas personas: só as mais recentes ficam. */
export const PERSONA_REPLAY_LIMIT = 200;

export function isMissingReplayTableError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && typeof current === "object" && current !== null; depth += 1) {
    const { code, message, cause } = current as {
      code?: unknown;
      message?: unknown;
      cause?: unknown;
    };
    if (
      typeof message === "string" &&
      (/relation "match_replays" does not exist/i.test(message) ||
        (code === "42P01" && message.includes("match_replays")))
    ) {
      return true;
    }
    current = cause;
  }
  return false;
}

async function prunePersonaReplays(db: ReplayDb, limit: number): Promise<void> {
  try {
    await db.execute(sql`
      delete from match_replays where match_id in (
        select r.match_id from match_replays r
        join match_history h on h.match_id = r.match_id
        where h.p1_persona_id is not null and h.p2_persona_id is not null
        order by h.finished_at desc, h.match_id desc
        offset ${limit}
      )
    `);
  } catch (error) {
    // Sem a migration 0016 não há partida de persona para limpar.
    if (!isMissingPersonaSchemaError(error)) throw error;
  }
}

export async function recordMatchReplay(
  db: ReplayDb,
  matchId: string,
  replay: MatchReplay,
  personaLimit: number = PERSONA_REPLAY_LIMIT,
): Promise<boolean> {
  const { v, ...columns } = replay;
  try {
    await db
      .insert(replayRows)
      .values({ matchId, formatVersion: v, ...columns })
      .onConflictDoNothing();
  } catch (error) {
    if (isMissingReplayTableError(error)) return false;
    throw error;
  }
  await prunePersonaReplays(db, personaLimit);
  return true;
}

export interface UserReplay {
  readonly matchId: string;
  /** O assento de quem lê; para quem não jogou, o de quem compartilhou. */
  readonly viewerSeat: "p1" | "p2";
  /** Quem lê não jogou: os passos usam o nome dos dois. */
  readonly spectator: boolean;
  readonly replay: MatchReplay;
  /** Os passos prontos deste leitor, empacotados (`sim/replay/frozen.ts`). */
  readonly steps?: Packed;
}

/**
 * O replay para qualquer conta logada que tenha o id exato da partida (#1471:
 * o id é um UUID aleatório, o link é a chave). Partida só entre personas, sem
 * nenhuma conta, continua só do admin. Inexistente, restrita e sem a tabela
 * devolvem o mesmo `null`. A resposta não leva conta nem persona.
 */
export async function getMatchReplay(
  db: ReplayDb,
  {
    matchId,
    accountId,
    admin,
    from,
  }: {
    readonly matchId: string;
    readonly accountId: string;
    readonly admin: boolean;
    /** O assento de quem compartilhou; só vale para quem não jogou. */
    readonly from?: "p1" | "p2";
  },
): Promise<UserReplay | null> {
  try {
    const [row] = await db
      .select({
        replay: replayRows,
        p1AccountId: matchHistory.p1AccountId,
        p2AccountId: matchHistory.p2AccountId,
      })
      .from(replayRows)
      .innerJoin(matchHistory, eq(matchHistory.matchId, replayRows.matchId))
      .where(eq(replayRows.matchId, matchId));
    if (row === undefined) return null;
    const spectator = row.p1AccountId !== accountId && row.p2AccountId !== accountId;
    const hasPerson = row.p1AccountId !== null || row.p2AccountId !== null;
    if (spectator && !hasPerson && !admin) return null;
    const { formatVersion, ...columns } = row.replay;
    const parsed = matchReplaySchema.safeParse({ ...columns, v: formatVersion });
    if (!parsed.success) return null;
    // Sem `from`, quem não jogou senta do lado da pessoa (se só um lado é uma).
    const personSeat = row.p1AccountId === null && row.p2AccountId !== null ? "p2" : "p1";
    const ownSeat = row.p2AccountId === accountId ? "p2" : "p1";
    const viewerSeat = spectator ? (from ?? personSeat) : ownSeat;
    const stored = parsed.data.players;
    const players = { ...stored, ...(await personaSeatNicks(db, matchId)) };
    const renames = seatRenames(stored, players);
    const steps = await readReplaySteps(db, matchId, viewerSeat, spectator, renames);
    return {
      matchId,
      viewerSeat,
      spectator,
      replay: { ...parsed.data, players },
      ...(steps === undefined ? {} : { steps }),
    };
  } catch (error) {
    if (isMissingReplayTableError(error)) return null;
    throw error;
  }
}
