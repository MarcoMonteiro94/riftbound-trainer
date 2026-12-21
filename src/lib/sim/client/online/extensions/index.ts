/**
 * Composição única das extensões do controller remoto: cada feature de I6–I9
 * edita o seu módulo em `extensions/` sem tocar no núcleo do controller.
 */

import type { RemoteControllerExtension } from "../types";
import { createQueueExtension } from "./queue";
import { createRankedResultExtension } from "./ranked-result";
import { createRematchExtension } from "./rematch";
import { createRetryExtension } from "./retry";

export function createRemoteExtensions(): readonly RemoteControllerExtension[] {
  return [
    createRematchExtension(),
    createRetryExtension(),
    createQueueExtension(),
    createRankedResultExtension(),
  ];
}
