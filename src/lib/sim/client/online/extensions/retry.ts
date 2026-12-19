/**
 * Extensão de retry de `stale_seq` no controller remoto (stub I6b): o retry
 * restrito de `chooseBattlefield` enquanto a escolha do viewer continua
 * pendente entra na sub-issue I6b. Por enquanto não consome rejeições.
 */

import type { RemoteControllerExtension } from "../types";

export function createRetryExtension(): RemoteControllerExtension {
  return {
    name: "retry",
    handleRejected() {
      return false;
    },
  };
}
