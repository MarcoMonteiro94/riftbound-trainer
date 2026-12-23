/** Medições sintéticas da régua para os E2E da aba Evolution (#1319). */
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import {
  savePersonaMeasurements,
  type PersonaMeasurementInput,
} from "../../../src/lib/db/persona-measurements";

export interface MeasureSeed {
  readonly personaId: string;
  readonly deckId: string;
  readonly version?: number;
  /** Vitórias em 64 partidas, por bot (Easy, Normal, Hard, Master). */
  readonly wins: readonly number[];
  readonly round?: string;
  readonly at: number;
  readonly ruler?: string;
  readonly decks?: number;
  readonly games?: number;
  readonly pairs?: number;
  readonly hardBot?: string;
  /** Diferença pareada contra a versão anterior (fração), com margem. */
  readonly paired?: { readonly difference: number; readonly half: number };
}

const BOTS = ["facil", "normal", "dificil", "mestre"] as const;

export function measurementRows(seed: MeasureSeed): PersonaMeasurementInput[] {
  const version = seed.version ?? 0;
  const decks = seed.decks ?? 8;
  const games = seed.games ?? decks * 8;
  return BOTS.map((botLevel, bot) => {
    const wins = seed.wins[bot]!;
    const deckResults = Array.from({ length: decks }, (_, deckIndex) => ({
      deckIndex,
      games: Math.floor(games / decks) + (deckIndex < games % decks ? 1 : 0),
      wins: Math.floor(wins / decks) + (deckIndex < wins % decks ? 1 : 0),
    }));
    return {
      rulerVersion: seed.ruler ?? "r1-92db4d7efe506807",
      personaId: seed.personaId,
      personaVersion: version,
      player: "heuristic",
      botLevel,
      deckId: seed.deckId,
      games,
      wins,
      unfinished: 0,
      ciLow: 0,
      ciHigh: 1,
      avgTurns: 14,
      avgPoints: 6,
      avgBotPoints: 6,
      roundId: seed.round ?? "e2e-round-1",
      pairs: seed.pairs ?? 4,
      botDecks: deckResults.map((deck) => deck.deckIndex),
      deckResults,
      pairedVersion: seed.paired ? version - 1 : null,
      pairedGames: seed.paired ? games : null,
      pairedDifference: seed.paired?.difference ?? null,
      pairedCiLow: seed.paired ? seed.paired.difference - seed.paired.half : null,
      pairedCiHigh: seed.paired ? seed.paired.difference + seed.paired.half : null,
      rulerBots: { facil: "1", normal: "1", dificil: seed.hardBot ?? "1", mestre: "1" },
      rulerDecks: "d1",
      rulerSeeds: "s1",
      measuredAt: seed.at,
    };
  });
}

export async function seedMeasurements(seeds: readonly MeasureSeed[]): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required for this spec (see .env.example)");
  const pool = new Pool({ connectionString: url });
  try {
    if (!(await savePersonaMeasurements(drizzle(pool), seeds.flatMap(measurementRows)))) {
      throw new Error("persona_measurements is missing: run pnpm db:migrate");
    }
  } finally {
    await pool.end();
  }
}
