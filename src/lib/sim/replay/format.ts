/**
 * O formato do replay de uma partida (#1364), o mesmo para as partidas online
 * (tabela `match_replays`) e as de treino (IndexedDB): configuração, nomes dos
 * jogadores, listas de
 * deck, cosméticos e artes, as jogadas que valeram (sem o futuro desfeito), o
 * hash das definições, o hash final, a versão do motor e hashes intermediários
 * (`checkpoints`), que dizem até onde um replay antigo ainda é confiável.
 * Nunca guarda conta, e-mail ou marca de persona.
 */

import { z } from "zod";
import type { SeatCosmetics } from "@/lib/cosmetics";
import type { DeckList } from "@/lib/sim/cards/deck-list";
import type { CardArtMap } from "@/lib/sim/cards/printing-art";
import { gameConfigSchema } from "@/lib/sim/engine/config";
import type { IntentInput } from "@/lib/sim/engine/intents";

export const REPLAY_FORMAT_VERSION = 1;

const seatPair = <T extends z.ZodType>(schema: T) => z.object({ p1: schema, p2: schema });
/** Objetos que só o motor e o catálogo leem: aqui só se confere que são objetos. */
const object = <T extends object>() =>
  z.custom<T>((value) => typeof value === "object" && value !== null && !Array.isArray(value));

export const replayCheckpointSchema = z.object({
  /** Quantas jogadas aplicadas; 0 é o estado inicial. */
  step: z.number().int().nonnegative(),
  hash: z.string(),
});

export const matchReplaySchema = z.object({
  v: z.literal(REPLAY_FORMAT_VERSION),
  config: gameConfigSchema,
  /** O nome de cada assento como aparecia na partida. */
  players: seatPair(z.string().min(1)),
  deckLists: seatPair(object<DeckList>()),
  cosmetics: seatPair(object<SeatCosmetics>()).nullable(),
  cardArts: seatPair(object<CardArtMap>()).nullable(),
  intents: z.array(object<IntentInput>()),
  defsHash: z.string(),
  finalHash: z.string(),
  engineVersion: z.string(),
  checkpoints: z.array(replayCheckpointSchema),
});

const PLACEHOLDER_NAME = /^player [12]$/i;
const EMAIL_LIKE = /[^\s@]+@[^\s@]+\.[^\s@]+/;

/** O nome que um replay guarda: nunca vazio, "Player 1/2" nem um e-mail. */
export function replayPlayerName(name: string | null | undefined): string {
  const trimmed = name?.trim() ?? "";
  return trimmed === "" || PLACEHOLDER_NAME.test(trimmed) || EMAIL_LIKE.test(trimmed)
    ? "Player"
    : trimmed;
}

export type ReplayCheckpoint = z.infer<typeof replayCheckpointSchema>;
export type MatchReplay = z.infer<typeof matchReplaySchema>;
