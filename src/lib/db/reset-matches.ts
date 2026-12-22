/**
 * Script de zerar partidas (#1316): `personas` apaga só partidas com persona
 * (p1 ou p2 com marca interna) e `all` apaga todas as partidas; em ambos os
 * casos remove também as partidas Ranked correspondentes e os detalhes por
 * carta em cascata. Não toca contas, perfis, decks, ranked_profiles nem a
 * tabela de personas. Em produção só roda com o OK do Marco: o CLI recusa
 * host não local sem `--allow-production`.
 */
import { inArray, isNotNull, or } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { matchHistory, rankedMatches } from "./schema";

export type ResetMatchesMode = "personas" | "all";

export interface ResetMatchesResult {
  readonly mode: ResetMatchesMode;
  readonly matchHistoryDeleted: number;
  readonly rankedMatchesDeleted: number;
}

export async function resetMatches(
  db: NodePgDatabase<Record<string, unknown>>,
  mode: ResetMatchesMode,
): Promise<ResetMatchesResult> {
  return db.transaction(async (tx) => {
    if (mode === "all") {
      const history = await tx.delete(matchHistory).returning({ matchId: matchHistory.matchId });
      const ranked = await tx.delete(rankedMatches).returning({ matchId: rankedMatches.matchId });
      return {
        mode,
        matchHistoryDeleted: history.length,
        rankedMatchesDeleted: ranked.length,
      };
    }
    const personaRows = await tx
      .select({ matchId: matchHistory.matchId })
      .from(matchHistory)
      .where(or(isNotNull(matchHistory.p1PersonaId), isNotNull(matchHistory.p2PersonaId)));
    const personaIds = personaRows.map((row) => row.matchId);
    const history = await tx
      .delete(matchHistory)
      .where(or(isNotNull(matchHistory.p1PersonaId), isNotNull(matchHistory.p2PersonaId)))
      .returning({ matchId: matchHistory.matchId });
    const ranked =
      personaIds.length === 0
        ? []
        : await tx
            .delete(rankedMatches)
            .where(inArray(rankedMatches.matchId, personaIds))
            .returning({ matchId: rankedMatches.matchId });
    return {
      mode,
      matchHistoryDeleted: history.length,
      rankedMatchesDeleted: ranked.length,
    };
  });
}

export interface ResetCliArgs {
  readonly mode: ResetMatchesMode;
  readonly allowProduction: boolean;
}

/** Lê `--personas` ou `--all` (exatamente um) e o `--allow-production` explícito. */
export function parseResetMatchArgs(argv: readonly string[]): ResetCliArgs {
  const wantsPersonas = argv.includes("--personas");
  const wantsAll = argv.includes("--all");
  if (wantsPersonas === wantsAll) {
    throw new Error("Usage: reset-matches.ts --personas | --all [--allow-production]");
  }
  return {
    mode: wantsPersonas ? "personas" : "all",
    allowProduction: argv.includes("--allow-production"),
  };
}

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

/** Local/CI roda direto; qualquer host fora de loopback exige o flag explícito. */
export function assertResetMatchTarget(
  rawUrl: string | undefined,
  options: { readonly allowProduction: boolean },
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
      throw new Error(
        "Refusing to reset matches on a non-local database without --allow-production (production only with Marco's OK)",
      );
    }
  }
  return trimmed;
}
