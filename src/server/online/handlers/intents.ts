/**
 * Handler de `intent`: exige assento ligado, exige partida iniciada e aplica
 * o envelope pelo caminho autoritativo (`room-match.ts`). Rejeições voltam
 * como `rejected` com o `intentId` do cliente; sucesso/duplicata não gera
 * mensagem extra além do `state` já transmitido.
 */

import type { ClientMessage } from "@/lib/sim/online";
import { applyIntentEnvelope } from "../room-match";
import type { RoomConnection } from "../room-types";
import type { RoomRuntime } from "../room-runtime";

type IntentMessage = Extract<ClientMessage, { type: "intent" }>;

export async function handleIntent(
  rt: RoomRuntime,
  connection: RoomConnection,
  message: IntentMessage,
): Promise<void> {
  const binding = rt.bindingOf(connection);
  if (binding === undefined) {
    rt.sendError(connection, "unauthorized", "Join or resume a room first");
    return;
  }
  const { room, seat } = binding;
  if (room.session === null) {
    rt.sendRejected(connection, "not_ready", "The match has not started", 0, message.intentId);
    return;
  }

  const outcome = await applyIntentEnvelope(rt, room, seat, {
    intentId: message.intentId,
    expectedSeq: message.expectedSeq,
    intent: message.intent,
  });
  if (!outcome.ok) {
    rt.sendRejected(connection, outcome.code, outcome.message, outcome.seq, message.intentId);
  }
}
