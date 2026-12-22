/**
 * Script de zerar partidas (#1316): `personas` apaga só partidas com persona
 * (p1 ou p2 com marca interna), as partidas Ranked ligadas a elas ou em que
 * um dos assentos é um `personas.ranked_id` e os perfis Ranked das próprias
 * personas. `all` apaga todas as partidas (`match_history`, `ranked_matches`
 * e `ranked_profiles`). Os pontos que uma pessoa ganhou ou perdeu contra uma
 * persona continuam em `ranked_profiles` no modo `personas` — não recalculamos
 * o Elo/histórico humano. Contas, perfis, decks e a tabela `personas` ficam
 * intactos. Em produção só roda com o OK do Marco: o CLI recusa host não
 * local sem `--allow-production`.
 */
import { inArray, isNotNull, or } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { matchHistory, personas, rankedMatches, rankedProfiles } from "./schema";

export type ResetMatchesMode = "personas" | "all";

export interface ResetMatchesResult {
  readonly mode: ResetMatchesMode;
  readonly matchHistoryDeleted: number;
  readonly rankedMatchesDeleted: number;
  readonly rankedProfilesDeleted: number;
}

export async function resetMatches(
  db: NodePgDatabase<Record<string, unknown>>,
  mode: ResetMatchesMode,
): Promise<ResetMatchesResult> {
  return db.transaction(async (tx) => {
    if (mode === "all") {
      const history = await tx.delete(matchHistory).returning({ matchId: matchHistory.matchId });
      const ranked = await tx.delete(rankedMatches).returning({ matchId: rankedMatches.matchId });
      const profiles = await tx
        .delete(rankedProfiles)
        .returning({ accountId: rankedProfiles.accountId });
      return {
        mode,
        matchHistoryDeleted: history.length,
        rankedMatchesDeleted: ranked.length,
        rankedProfilesDeleted: profiles.length,
      };
    }
    const personaRankedRows = await tx.select({ rankedId: personas.rankedId }).from(personas);
    const personaRankedIds = personaRankedRows.map((row) => row.rankedId);
    const personaRows = await tx
      .select({ matchId: matchHistory.matchId })
      .from(matchHistory)
      .where(or(isNotNull(matchHistory.p1PersonaId), isNotNull(matchHistory.p2PersonaId)));
    const personaMatchIds = personaRows.map((row) => row.matchId);
    const history = await tx
      .delete(matchHistory)
      .where(or(isNotNull(matchHistory.p1PersonaId), isNotNull(matchHistory.p2PersonaId)))
      .returning({ matchId: matchHistory.matchId });
    const rankedConditions = [];
    if (personaMatchIds.length > 0) {
      rankedConditions.push(inArray(rankedMatches.matchId, personaMatchIds));
    }
    if (personaRankedIds.length > 0) {
      rankedConditions.push(inArray(rankedMatches.accountP1, personaRankedIds));
      rankedConditions.push(inArray(rankedMatches.accountP2, personaRankedIds));
    }
    const ranked =
      rankedConditions.length === 0
        ? []
        : await tx
            .delete(rankedMatches)
            .where(or(...rankedConditions))
            .returning({ matchId: rankedMatches.matchId });
    const profiles =
      personaRankedIds.length === 0
        ? []
        : await tx
            .delete(rankedProfiles)
            .where(inArray(rankedProfiles.accountId, personaRankedIds))
            .returning({ accountId: rankedProfiles.accountId });
    return {
      mode,
      matchHistoryDeleted: history.length,
      rankedMatchesDeleted: ranked.length,
      rankedProfilesDeleted: profiles.length,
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
