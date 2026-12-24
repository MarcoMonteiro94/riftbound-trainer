/**
 * Composição única das extensões do controller remoto: cada feature de I6–I9
 * edita o seu módulo em `extensions/` sem tocar no núcleo do controller.
 */

import type { RemoteControllerExtension } from "../types";
import { createQueueExtension } from "./queue";
import { createRankedResultExtension } from "./ranked-result";
import { createRematchExtension } from "./rematch";
import { createRetryExtension } from "./retry";

/** `extra`: extensões que o controller também chama direto (a da série). */
export function createRemoteExtensions(
  ...extra: readonly RemoteControllerExtension[]
): readonly RemoteControllerExtension[] {
  return [
    ...extra,
    createRematchExtension(),
    createRetryExtension(),
    createQueueExtension(),
    createRankedResultExtension(),
  ];
}
