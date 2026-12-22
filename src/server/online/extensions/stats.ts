/**
 * Extensão de estatísticas (#1044/#1046): grava uma linha em `match_history`
 * quando uma partida online finalizada tem dois assentos autenticados e
 * distintos. Salas practice, modos inválidos, partidas sem resultado e
 * assentos guest/ausentes/iguais são ignorados com log estruturado sem PII.
 * A ingestão é idempotente por `matchId` (ON CONFLICT DO NOTHING) com retry
 * curto; falhas são logadas e nunca derrubam o broadcast do resultado.
 */

import {
  deckMetaFromResolved,
  deriveMatchHistoryDetails,
  type DeckMeta,
  type MatchHistoryInput,
  type MatchRecord,
  type MatchSession,
  type ResolvedDeck,
} from "@/lib/sim/online";
import { errorSummary } from "../log";
import type { RoomRuntime } from "../room-runtime";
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

function deckSnapshot(
  meta: DeckMeta | undefined,
  resolved: ResolvedDeck | undefined,
): DeckMeta | null {
  if (meta !== undefined) return meta;
  return resolved === undefined ? null : deckMetaFromResolved(resolved);
}

export function createStatsExtension(rt: RoomRuntime): RoomExtension {
  return {
    name: "stats",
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
          await recordDetails(rt, room, session, match, matchId);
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
