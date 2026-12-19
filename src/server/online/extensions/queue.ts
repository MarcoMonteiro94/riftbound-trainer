/**
 * Extensão I8b (stub): limpeza da fila de matchmaking em fechamento de
 * conexão/sala entra na sub-issue I8b. Por enquanto é no-op.
 */

import type { RoomRuntime } from "../room-runtime";
import type { RoomExtension } from "./types";

export function createQueueExtension(rt: RoomRuntime): RoomExtension {
  void rt;
  return { name: "queue" };
}
