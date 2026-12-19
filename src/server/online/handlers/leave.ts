/**
 * Handler de `leave` (stub I7a): sair da sala sem destruir o token (resume e
 * rematch) entra na sub-issue I7a. Enquanto isso responde `not_allowed`.
 */

import type { RoomConnection } from "../room-types";
import type { RoomRuntime } from "../room-runtime";

export function handleLeave(rt: RoomRuntime, connection: RoomConnection): void {
  rt.sendError(connection, "not_allowed", "This action is not available yet");
}
