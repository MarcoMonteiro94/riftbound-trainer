/**
 * Resultado Ranked no controller remoto (#1177): guarda no snapshot só o
 * próprio `rankedResult` (ou o erro) recebido depois do `state` final. Ignora
 * mensagens de outra partida (rematch/reconnect antigo).
 */
import type { RemoteControllerExtension } from "../types";

export function createRankedResultExtension(): RemoteControllerExtension {
  return {
    name: "ranked-result",
    handleServerMessage(message, api) {
      if (message.type !== "rankedResult") return false;
      const snapshot = api.getSnapshot();
      if (message.matchId !== snapshot.matchId) return true;
      if (message.result !== null) {
        api.patchSnapshot({
          rankedResult: message.result,
          ...(snapshot.rankedResultError === undefined ? {} : { rankedResultError: undefined }),
        });
      } else {
        api.patchSnapshot({
          ...(snapshot.rankedResult === undefined ? {} : { rankedResult: undefined }),
          rankedResultError: message.error ?? "Ranked rating is unavailable.",
        });
      }
      return true;
    },
  };
}
