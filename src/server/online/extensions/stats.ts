/**
 * Extensão de estatísticas (#1044/#1046): grava uma linha em `match_history`
 * quando uma partida online finalizada tem dois assentos autenticados e
 * distintos. Salas practice, modos inválidos, partidas sem resultado e
 * assentos guest/ausentes/iguais são ignorados com log estruturado sem PII.
 * A ingestão é idempotente por `matchId` (ON CONFLICT DO NOTHING) com retry
 * curto; falhas são logadas e nunca derrubam o broadcast do resultado.
 */

import {
  MatchSession,
  deckMetaFromResolved,
  deriveMatchHistoryDetails,
  type DeckMeta,
  type MatchHistoryInput,
  type MatchRecord,
  type ResolvedDeck,
  type SeriesState,
} from "@/lib/sim/online";
import { createMatchReplay, type ReplayRecordInput } from "@/lib/sim/replay/record";
import { replayPlayerName, type MatchReplay } from "@/lib/sim/replay/format";
import { freezeReplay } from "@/lib/sim/replay/freeze";
import type { CardDefinitionMap } from "@/lib/sim/engine";
import type { DeckList } from "@/lib/sim/cards";
import { errorSummary } from "../log";
import { reconstructDefs } from "../room-support";
import type { RoomRuntime } from "../room-runtime";
import { onlineBuildVersion } from "../version";
import type { ActiveRoom } from "../room-types";
import type { RoomExtension } from "./types";

const INGEST_ATTEMPTS = 2;
const INGEST_RETRY_DELAY_MS = 25;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function usableDeck(deck: DeckMeta | null): deck is DeckMeta {
  if (deck === null) return false;
  if (deck.name.trim() === "" || deck.legend.trim() === "" || deck.champion.trim() === "") {
    return false;
  }
  if (deck.source === "saved") return deck.deckId !== null && deck.deckId.trim() !== "";
  return deck.deckId === null;
}

/**
 * Per-match details for the meta statistics area (#1282): derived from the
 * final state, the canonical setup intents and the frozen deck lists. They
 * are stored after the base history row; any failure here is logged and never
 * blocks match finish, ranked rating or the current history row.
 */
async function recordDetails(
  rt: RoomRuntime,
  room: ActiveRoom,
  session: MatchSession,
  match: MatchRecord | null,
  matchId: string,
): Promise<void> {
  try {
    const p1List = match?.deckLists?.p1 ?? room.resolvedDecks.p1?.list;
    const p2List = match?.deckLists?.p2 ?? room.resolvedDecks.p2?.list;
    if (p1List === undefined || p2List === undefined) return;
    const details = deriveMatchHistoryDetails({
      matchId,
      config: session.config,
      defs: session.defs,
      intents: session.reconstructIntents(),
      state: session.state,
      deckLists: { p1: p1List, p2: p2List },
    });
    await rt.store.recordMatchHistoryDetails(details);
  } catch (error) {
    rt.logger.warn("stats_details_failed", { matchId, error: errorSummary(error) });
  }
}

/**
 * Os passos prontos (#1440): aqui o servidor está na versão em que a partida foi
 * jogada. Vêm depois da linha do replay, então uma falha deixa a partida
 * gravada como antes. Persona x persona não gera os passos (#1448): só partidas
 * com pelo menos uma pessoa, o backfill preenche as demais no PC.
 */
async function recordSteps(
  rt: RoomRuntime,
  replay: MatchReplay,
  defs: CardDefinitionMap,
  matchId: string,
  personasOnly: boolean,
): Promise<void> {
  if (personasOnly) {
    rt.logger.info("replay_steps_skipped", { matchId, reason: "personas_only" });
    return;
  }
  if (rt.store.recordReplaySteps === undefined) return;
  try {
    const startedAt = performance.now();
    const frozen = await freezeReplay(replay, defs, {
      pause: () => new Promise((resolve) => setImmediate(resolve)),
    });
    if (frozen === null) {
      rt.logger.warn("replay_steps_skipped", { matchId, reason: "checkpoint_mismatch" });
      return;
    }
    if (!(await rt.store.recordReplaySteps(matchId, frozen))) {
      rt.logger.info("replay_steps_skipped", { matchId, reason: "missing_schema" });
      return;
    }
    rt.logger.info("replay_steps_recorded", {
      matchId,
      steps: frozen.steps.length,
      ms: Math.round(performance.now() - startedAt),
    });
  } catch (error) {
    rt.logger.warn("replay_steps_failed", { matchId, error: errorSummary(error) });
  }
}

/**
 * O replay da partida (#1364). Roda solto: refazer a partida para os
 * checkpoints devolve o loop a cada bloco, e nenhuma falha chega ao resultado.
 * Os dados da sala são lidos antes da primeira pausa.
 */
async function recordReplay(
  rt: RoomRuntime,
  room: ActiveRoom,
  session: MatchSession,
  match: MatchRecord | null,
  matchId: string,
  personasOnly: boolean,
): Promise<void> {
  try {
    let p1List = match?.deckLists?.p1 ?? room.resolvedDecks.p1?.list;
    let p2List = match?.deckLists?.p2 ?? room.resolvedDecks.p2?.list;
    if (rt.store.recordMatchReplay === undefined) return;
    if (p1List === undefined || p2List === undefined) return;
    // In a best of 3 only the sideboard count is public (#1487); the replay
    // does not need the list to rebuild the game.
    if (room.record.series !== undefined) {
      p1List = withoutSideboard(p1List);
      p2List = withoutSideboard(p2List);
    }
    const input: ReplayRecordInput = {
      config: session.config,
      defs: session.defs,
      players: {
        p1: replayPlayerName(room.seats.p1?.name),
        p2: replayPlayerName(room.seats.p2?.name),
      },
      deckLists: { p1: { ...p1List }, p2: { ...p2List } },
      cosmetics: { ...session.cosmetics() },
      cardArts: match?.cardArts ? { ...match.cardArts } : null,
      intents: session.reconstructIntents(),
      finalHash: session.stateHash(),
      engineVersion: onlineBuildVersion(),
      pause: () => new Promise((resolve) => setImmediate(resolve)),
    };
    await input.pause?.();
    const record = await createMatchReplay(input);
    if (!(await rt.store.recordMatchReplay(matchId, record))) {
      rt.logger.info("replay_skipped", { matchId, reason: "missing_schema" });
      return;
    }
    await recordSteps(rt, record, session.defs, matchId, personasOnly);
  } catch (error) {
    rt.logger.warn("replay_failed", { matchId, error: errorSummary(error) });
  }
}

function withoutSideboard(list: DeckList): DeckList {
  return { ...list, sideboard: undefined };
}

/**
 * The details and replays of a series (#1487) wait for its end: both carry the
 * lists of each game, which would show the opponent the sideboard changes while
 * they still matter. Only games that have a history row get them, as usual.
 */
async function recordSeriesRecords(rt: RoomRuntime, room: ActiveRoom): Promise<void> {
  const games = room.record.series?.state?.games ?? [];
  const personasOnly =
    room.seats.p1?.personaId !== undefined && room.seats.p2?.personaId !== undefined;
  for (const { matchId } of games) {
    try {
      if ((await rt.store.getMatchHistory(matchId)) === null) continue;
      const match = await rt.store.getMatch(matchId);
      if (match === null) continue;
      const session = MatchSession.fromPersisted(match, reconstructDefs(match.deckLists));
      await recordDetails(rt, room, session, match, matchId);
      await recordReplay(rt, room, session, match, matchId, personasOnly);
    } catch (error) {
      rt.logger.warn("replay_failed", { matchId, error: errorSummary(error) });
    }
  }
}

function deckSnapshot(
  meta: DeckMeta | undefined,
  resolved: ResolvedDeck | undefined,
): DeckMeta | null {
  if (meta !== undefined) return meta;
  return resolved === undefined ? null : deckMetaFromResolved(resolved);
}

/** Links a game's records to its series; skipped without the optional table. */
async function recordSeriesGame(
  rt: RoomRuntime,
  series: SeriesState,
  matchId: string,
): Promise<void> {
  const game = series.games.findIndex((candidate) => candidate.matchId === matchId) + 1;
  if (game === 0) return;
  try {
    const stored = await rt.store.recordSeriesGame?.({ matchId, seriesId: series.id, game });
    if (stored === false) {
      rt.logger.info("series_link_skipped", { matchId, reason: "missing_schema" });
    }
  } catch (error) {
    rt.logger.warn("series_link_failed", { matchId, error: errorSummary(error) });
  }
}

export function createStatsExtension(rt: RoomRuntime): RoomExtension {
  return {
    name: "stats",
    async onSeriesAbandoned(room) {
      // Nothing left to hide from: the games played keep their records.
      await recordSeriesRecords(rt, room);
    },
    onSeriesFinished(room) {
      // Detached, like the replay of a single game.
      rt.trackBackground(recordSeriesRecords(rt, room));
    },
    async onMatchFinished(room, session, info) {
      const matchId = session.matchId;
      const skip = (reason: string): void => {
        if (room.historyAvailable !== true) room.historyAvailable = false;
        rt.logger.info("stats_ingest_skipped", { matchId, reason });
      };

      if (room.record.practice === true) {
        skip("practice");
        return;
      }
      const mode = room.record.mode;
      if (mode !== "casual" && mode !== "ranked") {
        skip("invalid_mode");
        return;
      }
      const status = session.state.status;
      if (status.kind !== "finished") {
        skip("not_finished");
        return;
      }
      const accountP1 = room.seats.p1?.accountId?.trim() || null;
      const accountP2 = room.seats.p2?.accountId?.trim() || null;
      const personaP1 = room.seats.p1?.personaId?.trim() || null;
      const personaP2 = room.seats.p2?.personaId?.trim() || null;
      if (
        (accountP1 === null && personaP1 === null) ||
        (accountP2 === null && personaP2 === null)
      ) {
        skip("missing_account");
        return;
      }
      if (accountP1 !== null && accountP2 !== null && accountP1 === accountP2) {
        skip("same_account");
        return;
      }

      let match: MatchRecord | null = null;
      try {
        match = await rt.store.getMatch(matchId);
      } catch (error) {
        rt.logger.warn("stats_match_lookup_failed", {
          matchId,
          error: errorSummary(error),
        });
      }

      const p1Deck = deckSnapshot(match?.deckMeta?.p1, room.resolvedDecks.p1);
      const p2Deck = deckSnapshot(match?.deckMeta?.p2, room.resolvedDecks.p2);
      if (!usableDeck(p1Deck) || !usableDeck(p2Deck)) {
        skip("missing_deck");
        return;
      }

      const finishedAt = info.finishedAt;
      const startedAt = match?.createdAt ?? room.record.createdAt;
      const winnerSeat = status.winner;
      const input: MatchHistoryInput = {
        matchId,
        roomId: room.record.id,
        rematchOf: match?.rematchOf ?? null,
        mode,
        season: info.season,
        startedAt,
        finishedAt,
        durationMs: Math.max(0, Math.trunc(finishedAt - startedAt)),
        endReason: status.reason,
        winnerSeat,
        p1AccountId: accountP1,
        p2AccountId: accountP2,
        p1PersonaId: personaP1,
        p2PersonaId: personaP2,
        winnerAccountId: winnerSeat === "p1" ? accountP1 : accountP2,
        p1Deck,
        p2Deck,
        createdAt: finishedAt,
      };

      let lastError: unknown;
      for (let attempt = 1; attempt <= INGEST_ATTEMPTS; attempt += 1) {
        try {
          await rt.store.recordMatchHistory(input);
          room.historyAvailable = true;
          rt.logger.info("stats_ingest_recorded", {
            matchId,
            mode: input.mode,
            season: input.season,
          });
          const series = room.record.series?.state;
          if (series) {
            await recordSeriesGame(rt, series, matchId);
          } else {
            const personasOnly = personaP1 !== null && personaP2 !== null;
            void recordReplay(rt, room, session, match, matchId, personasOnly);
            await recordDetails(rt, room, session, match, matchId);
          }
          return;
        } catch (error) {
          lastError = error;
          if (attempt < INGEST_ATTEMPTS) await delay(INGEST_RETRY_DELAY_MS);
        }
      }
      if (room.historyAvailable !== true) room.historyAvailable = false;
      rt.logger.error("stats_ingest_failed", {
        matchId,
        reason: "store_error",
        error: errorSummary(lastError),
      });
    },
  };
}
