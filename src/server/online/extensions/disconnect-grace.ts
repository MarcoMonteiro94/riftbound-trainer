/**
 * Extensão I6b (stub): carência de desconexão e `concede` automático do
 * assento ausente entram na sub-issue I6b. Por enquanto é no-op.
 */

import type { RoomRuntime } from "../room-runtime";
import type { RoomExtension } from "./types";

export function createDisconnectGraceExtension(rt: RoomRuntime): RoomExtension {
  void rt;
  return { name: "disconnect-grace" };
}
