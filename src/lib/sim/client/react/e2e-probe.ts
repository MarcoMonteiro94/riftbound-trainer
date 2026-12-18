import {
  getMight,
  type CardInstanceId,
  type CardType,
  type Domain,
  type PowerSymbol,
  type RunePool,
  type Seat,
} from "@/lib/sim/engine";
import type { MatchController } from "../match-controller";

/** A mão e as runas de um assento, para os E2Es conferirem o que o bot podia jogar. */
export interface E2eSeatInfo {
  readonly hand: readonly {
    readonly name: string;
    readonly type: CardType;
    readonly energyCost: number;
    readonly powerCost: readonly PowerSymbol[];
    readonly domains: readonly Domain[];
    readonly equip: boolean;
  }[];
  readonly runes: readonly { readonly domain: Domain | null; readonly exhausted: boolean }[];
  readonly pool: RunePool;
}

/** O que a suíte de propriedade (#782) lê do engine para comparar com o que a tela mostra. */
export interface E2eProbe {
  /** Might efetivo do engine para a carta, ou null se ela não existe. */
  might(id: string): number | null;
  /** Quantos intents legais o assento da tela tem agora. */
  legalCount(): number;
  /** O `status.kind` da partida. */
  status(): string;
  /** Mão, runas e pool de um assento, mesmo os ocultos do oponente. */
  seatInfo(seat: Seat): E2eSeatInfo;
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
    seatInfo(seat) {
      const state = controller.getState();
      const defOf = (id: CardInstanceId) => controller.defs[state.cards[id]!.defId]!;
      const zones = state.players[seat];
      return {
        hand: zones.hand.map((id) => {
          const def = defOf(id);
          return {
            name: def.name,
            type: def.type,
            energyCost: def.energyCost,
            powerCost: def.powerCost,
            domains: def.domains,
            equip: def.keywords?.some((keyword) => keyword.id === "equip") === true,
          };
        }),
        runes: zones.base
          .filter((id) => defOf(id).type === "rune")
          .map((id) => ({
            domain: defOf(id).domains[0] ?? null,
            exhausted: state.cards[id]!.exhausted,
          })),
        pool: state.runePools[seat],
      };
    },
  };
  window.__rbProbe = probe;
  return () => {
    if (window.__rbProbe === probe) delete window.__rbProbe;
  };
}
