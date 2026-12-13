/// <reference lib="webworker" />
/**
 * Entrada do Web Worker do bot: a busca roda aqui para não travar a UI.
 * Carregado por `createBotRunner` via `new Worker(new URL(...))`.
 */

import type { BotWorkerRequest } from "./bot-protocol";
import { createBotWorkerHost } from "./bot-worker-host";

const host = createBotWorkerHost();

self.onmessage = (event: MessageEvent<BotWorkerRequest>) => {
  const response = host.handle(event.data);
  if (response) self.postMessage(response);
};
