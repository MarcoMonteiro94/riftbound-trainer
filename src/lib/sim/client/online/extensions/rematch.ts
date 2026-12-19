/**
 * Extensão de rematch no controller remoto (F7 I7b): mantém `snapshot.rematch`
 * em dia com a mensagem `rematch` broadcast pelo servidor. O restante do
 * fluxo (votos, nova partida) fica em `handlers/rematch.ts` + extensão de sala.
 */

import type { RemoteControllerExtension } from "../types";

export function createRematchExtension(): RemoteControllerExtension {
  return {
    name: "rematch",
    handleServerMessage(message, api) {
      if (message.type !== "rematch") return false;
      api.patchSnapshot({ rematch: message.rematch });
      return true;
    },
  };
}
