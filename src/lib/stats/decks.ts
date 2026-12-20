/**
 * Agrupamento e top decks por snapshot de deck (#1044/S3).
 *
 * Regras conservadoras:
 * - deck salvo (`source: "saved"`) agrupa por `deck_id`; o nome/legenda/campeão
 *   exibidos vêm do snapshot mais recente do grupo (partida mais recente por
 *   `finished_at desc, match_id desc`), então renomear ou apagar o deck no
 *   catálogo não quebra nem divide o histórico;
 * - starter e custom agrupam pelo snapshot completo
 *   `source + name + legend + champion`;
 * - a ordenação é determinística: jogos desc, vitórias desc, depois
 *   nome/legenda/campeão/origem/deckId/key em ordem de code units.
 */
import { compareMatchKeysNewestFirst, compareText } from "./order";
import { isLowSample } from "./sample";
import { outcomeForAccount } from "./totals";
import type {
  StatsDeckSnapshot,
  StatsDeckSource,
  StatsMatchRecord,
  StatsMatchResult,
} from "./types";

export const DEFAULT_TOP_DECKS_LIMIT = 5;
export const DEFAULT_GLOBAL_TOP_DECKS_LIMIT = 10;
const DECK_SOURCES: readonly StatsDeckSource[] = ["starter", "saved", "custom"];

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/** Valida um snapshot com as mesmas invariantes de `validateMatchHistoryInput`. */
export function validateDeckSnapshot(deck: StatsDeckSnapshot): void {
  if (!DECK_SOURCES.includes(deck.source)) {
    throw new RangeError("deck.source is invalid");
  }
  if (!nonEmpty(deck.name)) throw new RangeError("deck.name must not be empty");
  if (!nonEmpty(deck.legend)) throw new RangeError("deck.legend must not be empty");
  if (!nonEmpty(deck.champion)) throw new RangeError("deck.champion must not be empty");
  if (deck.source === "saved") {
    if (!nonEmpty(deck.deckId)) throw new RangeError("deck.deckId is required for saved decks");
  } else if (deck.deckId !== null) {
    throw new RangeError("deck.deckId must be null unless the deck is saved");
  }
}

/**
 * Chave estável de agrupamento: `saved` usa o `deckId`; os demais usam o
 * snapshot completo (nome, legenda e campeão).
 */
export function deckGroupKey(deck: StatsDeckSnapshot): string {
  validateDeckSnapshot(deck);
  if (deck.source === "saved") return JSON.stringify(["saved", deck.deckId]);
  return JSON.stringify([deck.source, deck.name, deck.legend, deck.champion]);
}

export interface DeckUsageEntry {
  readonly deck: StatsDeckSnapshot;
  readonly result: StatsMatchResult;
  readonly matchId: string;
  readonly finishedAt: number;
}

export interface DeckUsage {
  readonly key: string;
  readonly source: StatsDeckSource;
  readonly deckId: string | null;
  readonly name: string;
  readonly legend: string;
  readonly champion: string;
  readonly games: number;
  readonly wins: number;
  readonly losses: number;
  /** `true` quando `games < 5` ("Low sample"). */
  readonly lowSample: boolean;
}

/**
 * Uma entrada por lado de partida (dois decks por partida) ou, com
 * `accountId`, só o deck da conta com o resultado na perspectiva dela.
 */
export function deckUsageEntries(
  matches: readonly StatsMatchRecord[],
  accountId?: string,
): DeckUsageEntry[] {
  const entries: DeckUsageEntry[] = [];
  for (const match of matches) {
    if (accountId !== undefined) {
      const outcome = outcomeForAccount(match, accountId);
      if (outcome === null) continue;
      entries.push({
        deck: outcome.ownDeck,
        result: outcome.result,
        matchId: match.matchId,
        finishedAt: match.finishedAt,
      });
      continue;
    }
    entries.push({
      deck: match.p1Deck,
      result: match.winnerSeat === "p1" ? "win" : "loss",
      matchId: match.matchId,
      finishedAt: match.finishedAt,
    });
    entries.push({
      deck: match.p2Deck,
      result: match.winnerSeat === "p2" ? "win" : "loss",
      matchId: match.matchId,
      finishedAt: match.finishedAt,
    });
  }
  return entries;
}

/** Ordem determinística dos decks: jogos desc, vitórias desc, depois snapshot. */
export function compareDeckUsage(a: DeckUsage, b: DeckUsage): number {
  if (a.games !== b.games) return b.games - a.games;
  if (a.wins !== b.wins) return b.wins - a.wins;
  const byName = compareText(a.name, b.name);
  if (byName !== 0) return byName;
  const byLegend = compareText(a.legend, b.legend);
  if (byLegend !== 0) return byLegend;
  const byChampion = compareText(a.champion, b.champion);
  if (byChampion !== 0) return byChampion;
  const bySource = compareText(a.source, b.source);
  if (bySource !== 0) return bySource;
  if (a.deckId !== b.deckId) {
    if (a.deckId === null) return -1;
    if (b.deckId === null) return 1;
    const byDeckId = compareText(a.deckId, b.deckId);
    if (byDeckId !== 0) return byDeckId;
  }
  return compareText(a.key, b.key);
}

interface DeckAccumulator {
  deck: StatsDeckSnapshot;
  latestFinishedAt: number;
  latestMatchId: string;
  games: number;
  wins: number;
}

/** Agrupa entradas por snapshot e devolve W-L por deck em ordem determinística. */
export function groupDecksBySnapshot(entries: readonly DeckUsageEntry[]): DeckUsage[] {
  const groups = new Map<string, DeckAccumulator>();
  for (const entry of entries) {
    const key = deckGroupKey(entry.deck);
    if (entry.result !== "win" && entry.result !== "loss") {
      throw new RangeError('result must be "win" or "loss"');
    }
    const existing = groups.get(key);
    if (existing === undefined) {
      groups.set(key, {
        deck: entry.deck,
        latestFinishedAt: entry.finishedAt,
        latestMatchId: entry.matchId,
        games: 1,
        wins: entry.result === "win" ? 1 : 0,
      });
      continue;
    }
    existing.games += 1;
    if (entry.result === "win") existing.wins += 1;
    const isNewer =
      compareMatchKeysNewestFirst(
        { finishedAt: entry.finishedAt, matchId: entry.matchId },
        { finishedAt: existing.latestFinishedAt, matchId: existing.latestMatchId },
      ) < 0;
    if (isNewer) {
      existing.deck = entry.deck;
      existing.latestFinishedAt = entry.finishedAt;
      existing.latestMatchId = entry.matchId;
    }
  }
  const usages: DeckUsage[] = [];
  for (const [key, group] of groups) {
    usages.push({
      key,
      source: group.deck.source,
      deckId: group.deck.deckId,
      name: group.deck.name,
      legend: group.deck.legend,
      champion: group.deck.champion,
      games: group.games,
      wins: group.wins,
      losses: group.games - group.wins,
      lowSample: isLowSample(group.games),
    });
  }
  return usages.sort(compareDeckUsage);
}

/** Top N decks (default 5) em ordem determinística; `limit` pode ser 0. */
export function topDecks(
  entries: readonly DeckUsageEntry[],
  limit: number = DEFAULT_TOP_DECKS_LIMIT,
): DeckUsage[] {
  if (!Number.isInteger(limit) || limit < 0) {
    throw new RangeError("limit must be a non-negative integer");
  }
  return groupDecksBySnapshot(entries).slice(0, limit);
}

/** Top decks do próprio jogador (default 5). */
export function topDecksForAccount(
  matches: readonly StatsMatchRecord[],
  accountId: string,
  limit: number = DEFAULT_TOP_DECKS_LIMIT,
): DeckUsage[] {
  return topDecks(deckUsageEntries(matches, accountId), limit);
}

/** Top decks globais (default 10), contando os dois decks de cada partida. */
export function topDecksGlobal(
  matches: readonly StatsMatchRecord[],
  limit: number = DEFAULT_GLOBAL_TOP_DECKS_LIMIT,
): DeckUsage[] {
  return topDecks(deckUsageEntries(matches), limit);
}
