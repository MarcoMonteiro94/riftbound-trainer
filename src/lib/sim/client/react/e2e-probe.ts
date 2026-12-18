import { getMight, type CardInstanceId } from "@/lib/sim/engine";
import type { MatchController } from "../match-controller";

/** O que a suíte de propriedade (#782) lê do engine para comparar com o que a tela mostra. */
export interface E2eProbe {
  /** Might efetivo do engine para a carta, ou null se ela não existe. */
  might(id: string): number | null;
  /** Quantos intents legais o assento da tela tem agora. */
  legalCount(): number;
  /** O `status.kind` da partida. */
  status(): string;
}

declare global {
  interface Window {
    __rbProbe?: E2eProbe;
  }
}

/** Só existe com `NEXT_PUBLIC_E2E=1` (build de E2E); em produção é no-op. Devolve o cleanup. */
export function installE2eProbe(controller: MatchController): () => void {
  if (process.env.NEXT_PUBLIC_E2E !== "1" || typeof window === "undefined") return () => {};
  const probe: E2eProbe = {
    might(id) {
      const state = controller.getState();
      const instance = state.cards[id as CardInstanceId];
      if (!instance) return null;
      return getMight(
        state,
        controller.defs,
        id as CardInstanceId,
        controller.rules.effectProviders,
      );
    },
    legalCount: () => controller.legalIntents(controller.viewer).length,
    status: () => controller.getState().status.kind,
  };
  window.__rbProbe = probe;
  return () => {
    if (window.__rbProbe === probe) delete window.__rbProbe;
  };
}
