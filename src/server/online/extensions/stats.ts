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
  seasonFor,
  type DeckMeta,
  type MatchHistoryInput,
  type MatchRecord,
  type ResolvedDeck,
} from "@/lib/sim/online";
import { errorSummary } from "../log";
import type { RoomRuntime } from "../room-runtime";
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
    async onMatchFinished(room, session) {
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
      const accountP1 = room.seats.p1?.accountId;
      const accountP2 = room.seats.p2?.accountId;
      if (
        accountP1 === undefined ||
        accountP2 === undefined ||
        accountP1.trim() === "" ||
        accountP2.trim() === ""
      ) {
        skip("missing_account");
        return;
      }
      if (accountP1 === accountP2) {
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

      const finishedAt = rt.now();
      const startedAt = match?.createdAt ?? room.record.createdAt;
      const winnerSeat = status.winner;
      const input: MatchHistoryInput = {
        matchId,
        roomId: room.record.id,
        rematchOf: match?.rematchOf ?? null,
        mode,
        season: seasonFor(finishedAt),
        startedAt,
        finishedAt,
        durationMs: Math.max(0, Math.trunc(finishedAt - startedAt)),
        endReason: status.reason,
        winnerSeat,
        p1AccountId: accountP1,
        p2AccountId: accountP2,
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
