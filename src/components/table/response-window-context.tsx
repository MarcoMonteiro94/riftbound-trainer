"use client";

/**
 * Contexto da janela de resposta online (issue #992, Opção A de #989). A mesa
 * genérica (`ChainPanel`/`ChainAction`) e o slot de prioridade só precisam saber
 * se há janela e como reabrir o modal; a superfície e a derivação vivem no
 * provedor online (`src/app/online/slots/response-modal.tsx`). Fora do online o
 * contexto é null e nada muda.
 */

import { createContext, useContext } from "react";
import type { ResponseWindow } from "@/lib/sim/client/online/response-window";

export interface ResponseWindowHandle {
  /** A janela derivada para o assento da tela, ou null. */
  readonly window: ResponseWindow | null;
  /** True quando o modal central está aberto (janela presente e não minimizada). */
  readonly open: boolean;
  /** True quando a janela existe mas a pessoa minimizou para ver o tabuleiro. */
  readonly minimized: boolean;
  /** Minimiza sem passar; nunca despacha intent. */
  minimize(): void;
  /** Reabre o modal da janela minimizada. */
  reopen(): void;
}

const ResponseWindowContext = createContext<ResponseWindowHandle | null>(null);

export const ResponseWindowContextProvider = ResponseWindowContext.Provider;

export function useResponseWindow(): ResponseWindowHandle | null {
  return useContext(ResponseWindowContext);
}
