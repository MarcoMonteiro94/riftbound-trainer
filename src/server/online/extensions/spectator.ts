/**
 * Extensão I9b (stub): sockets de espectador, broadcast da projeção própria e
 * contagem em sala/presença entram na sub-issue I9b. Por enquanto é no-op.
 */

import type { RoomRuntime } from "../room-runtime";
import type { RoomExtension } from "./types";

export function createSpectatorExtension(rt: RoomRuntime): RoomExtension {
  void rt;
  return { name: "spectator" };
}
