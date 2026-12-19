/**
 * Handler de `hello action:"spectate"` (stub I9b): registo de sockets
 * espectadores e broadcast da projeção própria entram nas sub-issues I9a/I9b.
 * Enquanto isso responde `not_allowed`, como em main.
 */

import type { RoomConnection } from "../room-types";
import type { RoomRuntime } from "../room-runtime";

export function handleSpectate(rt: RoomRuntime, connection: RoomConnection): void {
  rt.sendError(connection, "not_allowed", "Spectating is not available yet");
}
