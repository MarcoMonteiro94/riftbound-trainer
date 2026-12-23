/**
 * Contrato de `GET /api/admin/personas` (#1362): o que a lista do admin mostra.
 * Vai para o cliente, então não carrega identidade interna de assento (nem o
 * nome dela no código): só nicks, Legends, placar e tempos.
 */
import { z } from "zod";

const modeSchema = z.enum(["casual", "ranked"]);
const playerSchema = z.object({ nick: z.string(), legend: z.string().nullable() });
const playersSchema = z.object({ p1: playerSchema, p2: playerSchema });
const scoreSchema = z.object({ p1: z.number().int(), p2: z.number().int() });

export const liveTableSchema = z.object({
  code: z.string(),
  mode: modeSchema,
  players: playersSchema,
  startedAt: z.number(),
  /**
   * `"pending"` enquanto o placar é calculado, `null` quando a partida não dá
   * para refazer; `turn: null` é o Setup.
   */
  progress: z
    .union([
      z.object({ score: scoreSchema, turn: z.number().int().nullable() }),
      z.literal("pending"),
    ])
    .nullable(),
});

export const finishedMatchSchema = z.object({
  matchId: z.string(),
  mode: modeSchema,
  players: playersSchema,
  winner: z.enum(["p1", "p2"]),
  endReason: z.enum(["victory", "concede"]),
  score: scoreSchema.nullable(),
  turns: z.number().int().nullable(),
  durationMs: z.number(),
  finishedAt: z.number(),
});

export const liveMatchesSchema = z.object({
  live: z.array(liveTableSchema),
  recent: z.array(finishedMatchSchema),
});

export type LiveTable = z.infer<typeof liveTableSchema>;
export type FinishedMatch = z.infer<typeof finishedMatchSchema>;
export type LiveMatchesPayload = z.infer<typeof liveMatchesSchema>;
