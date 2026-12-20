/**
 * Hot-seat (#123): no modo prática a mesma tela joga os dois assentos. Este
 * módulo diz qual assento precisa agir agora, para a tela trocar sozinha para
 * ele. Puro: lê só campos públicos do estado, então serve com o estado
 * completo ou com a projeção de qualquer assento.
 */

import type { GameState, Seat } from "@/lib/sim/engine";

/**
 * O assento que age agora: quem responde a decisão pendente, quem ainda tem
 * mulligan pendente (117, #1030: os dois decidem ao mesmo tempo; no hot-seat
 * a tela mostra os pendentes em ordem, p1 antes), o First Player que começa o
 * jogo (118) ou quem tem Priority. Null quando a partida acabou ou ninguém
 * pode agir.
 */
export function seatToAct(state: GameState): Seat | null {
  if (state.status.kind === "finished") return null;
  if (state.pendingDecision !== null) return state.pendingDecision.seat;
  if (state.turn.phase === "battlefield") {
    // #606: both seats pick; the screen takes them in seat order.
    return state.setup?.picked.p1 === false ? "p1" : state.setup?.picked.p2 === false ? "p2" : null;
  }
  if (state.turn.phase === "turnOrder") return state.setup?.coinWinner ?? null;
  if (state.turn.phase === "mulligan") {
    if (state.turn.mulliganPending.p1) return "p1";
    if (state.turn.mulliganPending.p2) return "p2";
    return null;
  }
  if (state.turn.phase === "ready") return state.turn.firstPlayer;
  return state.chain.priority;
}
