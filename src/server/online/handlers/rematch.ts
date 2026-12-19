/**
 * Handler de `rematch` (stub I7b): votos dos dois assentos e criação da nova
 * partida entram na sub-issue I7b. Enquanto isso responde `not_allowed`, como
 * em main.
 */

import type { RoomConnection } from "../room-types";
import type { RoomRuntime } from "../room-runtime";

export function handleRematch(rt: RoomRuntime, connection: RoomConnection): void {
  rt.sendError(connection, "not_allowed", "This action is not available yet");
}
