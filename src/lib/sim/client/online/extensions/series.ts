/**
 * Extensão da melhor de 3 no controller remoto (#1488): guarda a mensagem
 * `series` e envia `seriesReady`, `seriesUnready` e `seriesConcede`. O servidor manda a série de
 * novo depois de cada `welcome` e `matchStart`, então um controller recriado não
 * precisa herdar nada.
 */

import type { SideboardChanges } from "@/lib/sim/cards";
import { PROTOCOL_VERSION, type ClientMessage } from "@/lib/sim/online";
import {
  canConcedeSeries,
  canSendReady,
  canWithdrawReady,
  receiveSeries,
  requestRefused,
  requestSent,
  type ClientSeries,
  type SeriesRequest,
} from "../series-state";
import type { RemoteControllerExtension, RemoteControllerExtensionApi } from "../types";

export interface SeriesExtension extends RemoteControllerExtension {
  get(): ClientSeries | null;
  ready(changes: SideboardChanges, api: RemoteControllerExtensionApi): boolean;
  unready(api: RemoteControllerExtensionApi): boolean;
  concede(api: RemoteControllerExtensionApi): boolean;
}

export function createSeriesExtension(): SeriesExtension {
  let series: ClientSeries | null = null;

  const update = (next: ClientSeries, api: RemoteControllerExtensionApi) => {
    series = next;
    api.notify();
  };

  const request = (
    kind: SeriesRequest,
    message: ClientMessage,
    api: RemoteControllerExtensionApi,
  ): boolean => {
    if (series === null || api.connection.status !== "connected") return false;
    if (!api.sendClientMessage(message)) return false;
    update(requestSent(series, kind), api);
    return true;
  };

  return {
    name: "series",
    get: () => series,
    ready(changes, api) {
      if (series === null || !canSendReady(series)) return false;
      return request(
        "ready",
        {
          type: "seriesReady",
          v: PROTOCOL_VERSION,
          game: series.view.game,
          swaps: changes.swaps ?? [],
          ...(changes.champion === undefined ? {} : { champion: changes.champion }),
        },
        api,
      );
    },
    unready(api) {
      if (series === null || !canWithdrawReady(series, api.seat)) return false;
      return request(
        "unready",
        { type: "seriesUnready", v: PROTOCOL_VERSION, game: series.view.game },
        api,
      );
    },
    concede(api) {
      if (series === null || !canConcedeSeries(series)) return false;
      return request("concede", { type: "seriesConcede", v: PROTOCOL_VERSION }, api);
    },
    handleServerMessage(message, api) {
      if (message.type === "series") {
        update(receiveSeries(series, message.series, api.seat, Date.now()), api);
        return true;
      }
      // Só o `error` que o servidor marca como da série mexe no pedido.
      if (message.type === "error" && message.about === "series" && series?.pending) {
        update(requestRefused(series, message.message), api);
        return true;
      }
      return false;
    },
    handleRejected({ message }, api) {
      // Desistir durante o jogo passa pelo `concede` dele, recusado sem intentId.
      if (series?.pending !== "concede" || message.intentId !== undefined) return false;
      update(requestRefused(series, message.message), api);
      return true;
    },
  };
}
