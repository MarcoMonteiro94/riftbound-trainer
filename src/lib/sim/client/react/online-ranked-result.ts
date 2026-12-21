"use client";

/**
 * Resultado Ranked no cliente (#1177): lê do controller remoto o próprio
 * `rankedResult` (ou o erro) enviado depois do `state` final. Enquanto nada
 * chegou, fica em `loading`; após o timeout vira `error` para a tela oferecer
 * o link do leaderboard. Não inventa valores.
 */
import { useEffect, useState } from "react";
import type { RankedResultView } from "@/lib/sim/online";
import { useRemoteRead } from "./online-remote-read";

export const RANKED_RESULT_TIMEOUT_MS = 8_000;
export const RANKED_RESULT_FALLBACK_ERROR = "Ranked rating is unavailable.";

export interface RankedResultState {
  readonly status: "loading" | "ready" | "error";
  readonly result: RankedResultView | null;
  readonly error: string | null;
}

export function useRankedResult(timeoutMs: number = RANKED_RESULT_TIMEOUT_MS): RankedResultState {
  const result = useRemoteRead((remote) => remote.getRankedResult(), null);
  const error = useRemoteRead((remote) => remote.getRankedResultError(), null);
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (result !== null || error !== null || timedOut) return;
    const timer = setTimeout(() => setTimedOut(true), Math.max(0, timeoutMs));
    return () => clearTimeout(timer);
  }, [result, error, timedOut, timeoutMs]);

  if (result !== null) return { status: "ready", result, error: null };
  if (error !== null) return { status: "error", result: null, error };
  if (timedOut) {
    return { status: "error", result: null, error: RANKED_RESULT_FALLBACK_ERROR };
  }
  return { status: "loading", result: null, error: null };
}
