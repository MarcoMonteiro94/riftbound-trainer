/**
 * Contrato público das estatísticas do meta (`/api/stats/meta*`): só agregados,
 * nunca conta, UUID, e-mail, nome de jogador ou nome de deck. Contagens cruas;
 * percentual, margem de erro e grupos são calculados em `meta-math.ts`.
 */
import { z } from "zod";
import { globalStatsModeSchema } from "./global";
import { statsPeriodSchema, statsSeasonSchema } from "./period";

const count = z.number().int().min(0);
const legend = z.string().min(1);
const card = z.string().min(1);

export const metaRecordSchema = z.object({ games: count, wins: count });

/** Uma Legend contra outra diferente, na perspectiva de `legend`. */
export const metaCellSchema = z.object({
  legend,
  opponent: legend,
  games: count,
  wins: count,
  /** Só partidas com ordem gravada: `first.games + second.games <= games`. */
  first: metaRecordSchema,
  second: metaRecordSchema,
  medianTurns: z.number().nullable(),
});

/** Espelho: `matches` partidas; `first` = vitórias de quem jogou primeiro. */
export const metaMirrorSchema = z.object({
  legend,
  matches: count,
  first: metaRecordSchema,
  medianTurns: z.number().nullable(),
});

/** `games`/`wins` não contam espelho. `players` = contas distintas, com espelho. */
export const metaLegendSchema = z.object({
  legend,
  games: count,
  wins: count,
  mirrors: count,
  players: count,
  first: metaRecordSchema,
  second: metaRecordSchema,
  medianTurns: z.number().nullable(),
});

const metaFiltersSchema = z.object({
  period: statsPeriodSchema,
  season: statsSeasonSchema.nullable(),
  mode: globalStatsModeSchema,
  periodLabel: z.string().min(1),
  /** ISO 8601 em UTC. */
  updatedAt: z.string().min(1),
});

/** GET /api/stats/meta?period=&season=&mode= */
export const metaOverviewSchema = metaFiltersSchema.extend({
  matches: count,
  players: count,
  legends: z.array(metaLegendSchema),
  cells: z.array(metaCellSchema),
  mirrors: z.array(metaMirrorSchema),
});

/** `copies[i]` = listas com `i + 1` cópias (3 ou mais entram na última). */
export const metaCardSchema = z.object({
  card,
  lists: count,
  copies: z.tuple([count, count, count]),
  totalCopies: count,
});

/** Mãos (uma por assento) em que a carta apareceu na oferecida, devolvida e mantida. */
export const metaHandCardSchema = z.object({
  card,
  opening: count,
  returned: count,
  kept: count,
});

export const metaDeckCardSchema = z.object({ card, copies: z.number().int().min(1) });

/** Lista idêntica usada por 3 ou mais contas distintas. */
export const metaPopularDeckSchema = z.object({
  champion: card,
  players: z.number().int().min(3),
  games: count,
  wins: count,
  main: z.array(metaDeckCardSchema),
  runes: z.array(metaDeckCardSchema),
  battlefields: z.array(metaDeckCardSchema),
});

/** GET /api/stats/meta/legend?legend=&period=&season=&mode= */
export const metaLegendDetailSchema = metaFiltersSchema.extend({
  legend,
  /** Lados de partida com lista gravada; 0 = "Not tracked yet". */
  lists: count,
  cards: z.array(metaCardSchema),
  battlefields: z.array(z.object({ card, lists: count })),
  /** Lados com mão gravada; `keptAll` = mulligan sem devolver carta. */
  hands: z.object({ tracked: count, keptAll: count, cards: z.array(metaHandCardSchema) }),
  popularDecks: z.array(metaPopularDeckSchema),
});

export type MetaRecord = z.infer<typeof metaRecordSchema>;
export type MetaCell = z.infer<typeof metaCellSchema>;
export type MetaMirror = z.infer<typeof metaMirrorSchema>;
export type MetaLegend = z.infer<typeof metaLegendSchema>;
export type MetaOverview = z.infer<typeof metaOverviewSchema>;
export type MetaCard = z.infer<typeof metaCardSchema>;
export type MetaHandCard = z.infer<typeof metaHandCardSchema>;
export type MetaPopularDeck = z.infer<typeof metaPopularDeckSchema>;
export type MetaLegendDetail = z.infer<typeof metaLegendDetailSchema>;
