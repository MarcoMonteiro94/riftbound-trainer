/**
 * Extensão de fila (F7 I8b): remove o ticket de espera quando o socket fecha
 * antes do pareamento. A criação da sala/partida e o timeout vivem no
 * `QueueService`.
 */

import { queueServiceFor } from "../queue-service";
import type { RoomRuntime } from "../room-runtime";
import type { RoomExtension } from "./types";

export function createQueueExtension(rt: RoomRuntime): RoomExtension {
  return {
    name: "queue",
    onConnectionClosed(connection): void {
      queueServiceFor(rt)?.onConnectionClosed(connection);
    },
  };
}
