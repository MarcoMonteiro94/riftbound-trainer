/**
 * Estado da melhor de 3 no cliente (#1488), puro: a última visão que o servidor
 * mandou, o prazo entre jogos no relógio local e o que foi enviado e ainda não
 * teve resposta.
 */

import type { Seat } from "@/lib/sim/engine";
import type { SeriesView } from "@/lib/sim/online";

export type SeriesRequest = "ready" | "unready" | "concede";

export interface ClientSeries {
  readonly view: SeriesView;
  /** Quando a janela entre jogos fecha, no relógio local (ms); null fora dela. */
  readonly deadlineAt: number | null;
  readonly pending: SeriesRequest | null;
  /** Por que o último pedido (ready, unready ou concede) foi recusado. */
  readonly error: string | null;
}

export function receiveSeries(
  previous: ClientSeries | null,
  view: SeriesView,
  seat: Seat,
  now: number,
): ClientSeries {
  const between = view.between;
  // `remainingMs` não depende do relógio do servidor; o antigo não o manda.
  const deadlineAt =
    between === undefined
      ? null
      : between.remainingMs === undefined
        ? between.deadlineAt
        : now + between.remainingMs;
  const same =
    previous !== null && previous.view.game === view.game && previous.view.phase === view.phase;
  const ready = between?.ready[seat] === true;
  const answered: Record<SeriesRequest, boolean> = {
    ready: !same || ready,
    unready: !same || !ready,
    concede: view.phase === "over",
  };
  const pending = previous?.pending ?? null;
  return {
    view,
    deadlineAt,
    pending: pending === null || answered[pending] ? null : pending,
    error: same ? previous.error : null,
  };
}

export const requestSent = (series: ClientSeries, pending: SeriesRequest): ClientSeries => ({
  ...series,
  pending,
  error: null,
});

export const requestRefused = (series: ClientSeries, error: string): ClientSeries => ({
  ...series,
  pending: null,
  error,
});

export const canSendReady = (series: ClientSeries): boolean =>
  series.view.phase === "between" && series.pending === null;

/** "Change again": pronto, antes do próximo jogo, num servidor que aceita voltar. */
export const canWithdrawReady = (series: ClientSeries, seat: Seat): boolean => {
  const between = series.view.between;
  return series.pending === null && between?.canUnready === true && between.ready[seat] === true;
};

export const canConcedeSeries = (series: ClientSeries): boolean =>
  series.view.phase !== "over" && series.pending === null;

/** Ms até o próximo jogo começar sozinho; null fora da janela entre jogos. */
export const seriesTimeLeft = (series: ClientSeries, now: number): number | null =>
  series.deadlineAt === null ? null : Math.max(0, series.deadlineAt - now);
