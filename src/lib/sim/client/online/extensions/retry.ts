/**
 * Extensão de retry do controller remoto (F7 I6b, decisão D4): só
 * `chooseBattlefield` em `stale_seq` é reenviado, e somente enquanto a escolha
 * do viewer continua pendente no snapshot atual. Quando o snapshot novo já
 * mostra a escolha aplicada (ou a fase avançou), a rejeição é suprimida sem
 * retry. Nunca reenvia prioridade, passe, decisão ou turno.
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
      if (local.intent.type !== "chooseBattlefield") return false;
      const pickIndex = local.intent.index;

      const snapshot = api.getSnapshot();
      const view = snapshot.view;
      const setup = view.setup;
      const stillPicking =
        view.status.kind === "setup" &&
        view.turn.phase === "battlefield" &&
        setup !== undefined &&
        setup.picked[api.seat] === false;
      const legalPick = snapshot.legal.some(
        (intent) =>
          intent.type === "chooseBattlefield" &&
          intent.seat === api.seat &&
          intent.index === pickIndex,
      );
      if (!stillPicking || !legalPick) {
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
