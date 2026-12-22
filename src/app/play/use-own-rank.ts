"use client";

/**
 * Sua faixa Ranked da temporada, lida da própria app (`/api/leaderboard`, #1111)
 * para a mesa não depender do servidor do online. `null` enquanto não se sabe.
 */

import { useEffect, useState } from "react";
import type { LeaderboardPayload } from "@/lib/leaderboard";
import { BASE_RATING } from "@/lib/sim/online/ranked";
import { rankLines, type RankLines } from "./play-model";

export function useOwnRank(enabled: boolean): RankLines | null {
  const [rank, setRank] = useState<RankLines | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void fetch("/api/leaderboard?limit=1", { signal: controller.signal })
      .then((response) => (response.ok ? (response.json() as Promise<LeaderboardPayload>) : null))
      .then((payload) => {
        if (payload === null) return;
        // Sem partida Ranked na temporada, vale a pontuação de partida.
        const { rating = BASE_RATING, games = 0 } = payload.me ?? {};
        setRank(rankLines(rating, games));
      })
      .catch(() => {});
    return () => controller.abort();
  }, [enabled]);
  return rank;
}
