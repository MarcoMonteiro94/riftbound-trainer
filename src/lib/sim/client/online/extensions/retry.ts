/**
 * Extensão de retry do controller remoto (F7 I6b, decisão D4; #1030): um
 * `chooseBattlefield` ou um `mulligan` rejeitado por `stale_seq` é reenviado
 * com o seq atual, e somente enquanto a escolha do viewer continua pendente
 * no snapshot atual. Nos dois passos simultâneos o outro assento pode ter
 * avançado o seq antes de a escolha chegar; ela continua válida sobre a mão
 * intacta. Quando o snapshot novo já mostra a escolha aplicada (ou a fase
 * avançou), a rejeição é suprimida sem retry. Nunca reenvia prioridade,
 * passe, decisão ou turno.
 */

import { PROTOCOL_VERSION } from "@/lib/sim/online";
import type { RemoteControllerExtension } from "../types";

export function createRetryExtension(): RemoteControllerExtension {
  let lastRetry: { readonly intentId: string; readonly seq: number } | null = null;
  return {
    name: "retry",
    handleRejected(context, api) {
      if (context.message.code !== "stale_seq") return false;
      const local = api.getLastLocalIntent();
      if (local === null) return false;
      if (context.message.intentId !== undefined && context.message.intentId !== local.intentId) {
        return false;
      }
      const snapshot = api.getSnapshot();
      const view = snapshot.view;
      let stillPending: boolean;
      let legalPick: boolean;
      if (local.intent.type === "chooseBattlefield") {
        const setup = view.setup;
        const index = local.intent.index;
        stillPending =
          view.status.kind === "setup" &&
          view.turn.phase === "battlefield" &&
          setup !== undefined &&
          setup.picked[api.seat] === false;
        legalPick = snapshot.legal.some(
          (intent) =>
            intent.type === "chooseBattlefield" &&
            intent.seat === api.seat &&
            intent.index === index,
        );
      } else if (local.intent.type === "mulligan") {
        const cardIds = local.intent.cardIds;
        stillPending =
          view.status.kind === "setup" &&
          view.turn.phase === "mulligan" &&
          view.turn.mulliganPending[api.seat] === true;
        legalPick = snapshot.legal.some(
          (intent) =>
            intent.type === "mulligan" &&
            intent.seat === api.seat &&
            intent.cardIds.length === cardIds.length &&
            cardIds.every((id) => intent.cardIds.includes(id)),
        );
      } else {
        return false;
      }
      if (!stillPending || !legalPick) {
        // A newer snapshot already arrived with the choice settled: swallow the
        // stale rejection instead of asking the player to pick again.
        return snapshot.seq >= context.message.seq;
      }

      const expectedSeq = Math.max(snapshot.seq, context.message.seq);
      if (lastRetry?.intentId === local.intentId && expectedSeq <= lastRetry.seq) return false;
      const intent = { ...local.intent, seat: api.seat };
      const sent = api.sendClientMessage({
        type: "intent",
        v: PROTOCOL_VERSION,
        intentId: local.intentId,
        expectedSeq,
        intent,
      });
      if (!sent) return false;
      lastRetry = { intentId: local.intentId, seq: expectedSeq };
      const sentAt = Date.now();
      api.setPendingIntent({ intentId: local.intentId, intent, expectedSeq, sentAt });
      api.setLastLocalIntent({ intentId: local.intentId, intent, sentAt });
      api.notify();
      return true;
    },
  };
}
