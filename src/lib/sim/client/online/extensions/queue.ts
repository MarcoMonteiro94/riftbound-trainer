/**
 * Extensão de fila no controller remoto (stub I8b): mensagens `queue`
 * recebidas em partida/sala entram na sub-issue I8b. Por enquanto são no-op.
 */

import type { RemoteControllerExtension } from "../types";

export function createQueueExtension(): RemoteControllerExtension {
  return {
    name: "queue",
    handleServerMessage() {
      return false;
    },
  };
}
