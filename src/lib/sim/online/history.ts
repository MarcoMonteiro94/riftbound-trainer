/**
 * Histórico persistente de partidas online (#1044/#1046): tipos puros do
 * contrato de ingestão/consulta e validação usada pelo repositório e pelo
 * `MemoryOnlineStore`. A tabela `match_history` é desacoplada de salas,
 * partidas e decks (sem FK), com PK `match_id` para idempotência.
 */
import type { GameEndReason, Seat } from "@/lib/sim/engine";
import type { DeckMeta, DeckSource } from "./decks";
import { SEASON_PATTERN } from "./ranked";
import type { MatchMode } from "./protocol";

export const MATCH_HISTORY_MODES: readonly MatchMode[] = ["casual", "ranked"];
export const MATCH_HISTORY_REASONS: readonly GameEndReason[] = ["concede", "victory"];
export const DECK_SOURCE_VALUES: readonly DeckSource[] = ["starter", "saved", "custom"];

export interface MatchHistoryInput {
  readonly matchId: string;
  readonly roomId: string;
  readonly rematchOf: string | null;
  readonly mode: MatchMode;
  readonly season: string;
  /** Início real da partida (ms), vindo de `online_matches.created_at`. */
  readonly startedAt: number;
  /** Instante do fim no servidor (ms). */
  readonly finishedAt: number;
  readonly durationMs: number;
  readonly endReason: GameEndReason;
  readonly winnerSeat: Seat;
  readonly p1AccountId: string | null;
  readonly p2AccountId: string | null;
  /** Marca interna de persona por assento (#1316); nunca sai em API pública. */
  readonly p1PersonaId?: string | null;
  readonly p2PersonaId?: string | null;
  /** Conta vencedora; `null` quando o vencedor é uma persona. */
  readonly winnerAccountId: string | null;
  readonly p1Deck: DeckMeta;
  readonly p2Deck: DeckMeta;
  /** Timestamp da linha de histórico; default = finishedAt. */
  readonly createdAt?: number;
}

export interface MatchHistoryRecord extends MatchHistoryInput {
  readonly createdAt: number;
}

export interface MatchHistoryFilter {
  /** Filtra partidas em que a conta jogou em qualquer assento. */
  readonly accountId?: string;
  readonly mode?: MatchMode;
  readonly season?: string;
  readonly limit?: number;
}

export interface MatchHistoryModeSummary {
  readonly games: number;
  readonly wins: number;
  readonly losses: number;
}

export interface MatchHistoryAccountSummary {
  readonly accountId: string;
  readonly games: number;
  readonly wins: number;
  readonly losses: number;
  readonly byMode: Readonly<Record<MatchMode, MatchHistoryModeSummary>>;
}

export interface MatchHistorySummary {
  readonly games: number;
  readonly byMode: Readonly<Record<MatchMode, number>>;
  /** Presente quando o filtro informa `accountId` (W/L do ponto de vista da conta). */
  readonly account?: MatchHistoryAccountSummary;
}

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function validateDeck(seat: "p1" | "p2", deck: DeckMeta): void {
  const prefix = `${seat}Deck`;
  if (!DECK_SOURCE_VALUES.includes(deck.source)) {
    throw new Error(`${prefix}.source is invalid`);
  }
  if (!nonEmpty(deck.name)) throw new Error(`${prefix}.name must not be empty`);
  if (!nonEmpty(deck.legend)) throw new Error(`${prefix}.legend must not be empty`);
  if (!nonEmpty(deck.champion)) throw new Error(`${prefix}.champion must not be empty`);
  if (deck.source === "saved") {
    if (!nonEmpty(deck.deckId)) throw new Error(`${prefix}.deckId is required for saved decks`);
  } else if (deck.deckId !== null) {
    throw new Error(`${prefix}.deckId must be null unless the deck is saved`);
  }
}

/**
 * Validates the invariants mirrored by the DB checks: mode/season/seat/reason,
 * duration, distinct accounts, coherent winner and a non-empty deck snapshot.
 */
export function validateMatchHistoryInput(input: MatchHistoryInput): void {
  if (!nonEmpty(input.matchId)) throw new Error("matchId is required");
  if (!nonEmpty(input.roomId)) throw new Error("roomId is required");
  if (!MATCH_HISTORY_MODES.includes(input.mode)) throw new Error("mode is invalid");
  if (!SEASON_PATTERN.test(input.season)) throw new Error("season must be YYYY-MM");
  if (!Number.isFinite(input.startedAt)) throw new Error("startedAt must be finite");
  if (!Number.isFinite(input.finishedAt)) throw new Error("finishedAt must be finite");
  if (input.createdAt !== undefined && !Number.isFinite(input.createdAt)) {
    throw new Error("createdAt must be finite");
  }
  if (!Number.isFinite(input.durationMs) || input.durationMs < 0) {
    throw new Error("durationMs must be >= 0");
  }
  if (!MATCH_HISTORY_REASONS.includes(input.endReason)) throw new Error("endReason is invalid");
  if (input.winnerSeat !== "p1" && input.winnerSeat !== "p2") {
    throw new Error("winnerSeat is invalid");
  }
  if (
    input.p1AccountId !== null &&
    input.p2AccountId !== null &&
    input.p1AccountId === input.p2AccountId
  ) {
    throw new Error("p1AccountId and p2AccountId must be different");
  }
  const p1PersonaId = input.p1PersonaId ?? null;
  const p2PersonaId = input.p2PersonaId ?? null;
  if (p1PersonaId !== null && !nonEmpty(p1PersonaId)) {
    throw new Error("p1PersonaId must not be empty");
  }
  if (p2PersonaId !== null && !nonEmpty(p2PersonaId)) {
    throw new Error("p2PersonaId must not be empty");
  }
  if (input.p1AccountId !== null && p1PersonaId !== null) {
    throw new Error("p1AccountId and p1PersonaId cannot both be set");
  }
  if (input.p2AccountId !== null && p2PersonaId !== null) {
    throw new Error("p2AccountId and p2PersonaId cannot both be set");
  }
  if (p1PersonaId !== null && p1PersonaId === p2PersonaId) {
    throw new Error("p1PersonaId and p2PersonaId must be different");
  }
  if (input.winnerAccountId !== null && !nonEmpty(input.winnerAccountId)) {
    throw new Error("winnerAccountId must not be empty");
  }
  const winnerAccount = input.winnerSeat === "p1" ? input.p1AccountId : input.p2AccountId;
  if (input.winnerAccountId !== winnerAccount) {
    throw new Error(`winnerAccountId must match the ${input.winnerSeat} account`);
  }
  validateDeck("p1", input.p1Deck);
  validateDeck("p2", input.p2Deck);
}
