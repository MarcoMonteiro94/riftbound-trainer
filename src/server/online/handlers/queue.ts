/**
 * Handler de `queue` (F7 I8b): join/cancel da fila de Quick match. O trabalho
 * fica no `QueueService` (matchmaker + criação da sala/partida + cleanup).
 * Conexões já ligadas a uma sala continuam recebendo `not_allowed` (contrato
 * do stub do refactor `#864`).
 */

import type { ClientMessage } from "@/lib/sim/online";
import { ensureQueueService } from "../queue-service";
import type { RoomConnection } from "../room-types";
import type { RoomRuntime } from "../room-runtime";

type QueueMessage = Extract<ClientMessage, { type: "queue" }>;

export async function handleQueue(
  rt: RoomRuntime,
  connection: RoomConnection,
  message: QueueMessage,
): Promise<void> {
  if (message.action === "cancel") {
    ensureQueueService(rt).handleCancel(rt, connection);
    return;
  }
  if (rt.bindingOf(connection) !== undefined) {
    rt.sendError(connection, "not_allowed", "This action is not available yet");
    return;
  }
  await ensureQueueService(rt).handleJoin(rt, connection, message);
}
