/**
 * Extensão I6a (stub): deadlines de ação e `chooseTimeoutIntent` ainda serão
 * implementados na sub-issue I6a. Por enquanto é no-op: os relógios padrão
 * continuam vazios e nenhum timeout é agendado.
 */

import type { RoomRuntime } from "../room-runtime";
import type { RoomExtension } from "./types";

export function createActionTimersExtension(rt: RoomRuntime): RoomExtension {
  void rt;
  return { name: "action-timers" };
}
