/**
 * Handler de `queue` (stub I8b): fila de matchmaking e pareamento entram nas
 * sub-issues I8a (matchmaker puro) e I8b (wiring + UI). Enquanto isso
 * responde `not_allowed`.
 */

import type { RoomConnection } from "../room-types";
import type { RoomRuntime } from "../room-runtime";

export function handleQueue(rt: RoomRuntime, connection: RoomConnection): void {
  rt.sendError(connection, "not_allowed", "This action is not available yet");
}
