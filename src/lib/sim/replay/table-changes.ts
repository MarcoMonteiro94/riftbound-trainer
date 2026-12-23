/**
 * O que a mesa mostra de um estado, para dizer se um passo do replay muda
 * alguma coisa (#1384). O replay mostra as duas mãos, então a chave parte do
 * estado completo: a mesa (`buildTableView`, a mesma da partida) mais o que
 * outros painéis desenham e ela não traz (chain, fim de jogo, XP, contadores).
 * Priority, passes, decisões pendentes, Cleanups e o histórico do turno ficam
 * de fora: não aparecem na mesa.
 */

import { buildTableView } from "@/lib/sim/client/table-view";
import { SEATS } from "@/lib/sim/engine/types";
import type { CardDefinitionMap, GameState } from "@/lib/sim/engine";

export function tableKey(state: GameState, defs: CardDefinitionMap): string {
  return JSON.stringify([
    buildTableView(state, defs, "p1"),
    state.chain.items,
    state.status,
    SEATS.map((seat) => {
      const { xp, sideLegends, collection } = state.players[seat];
      return [xp ?? 0, sideLegends, collection];
    }),
    state.battlefields.map((bf) => bf.facedownExtra),
    Object.values(state.cards).flatMap((card) => {
      const marks = [
        card.counters,
        card.empowered,
        card.empowerTimes,
        card.addedTags,
        card.namedTag,
        card.namedCard,
      ];
      return marks.every((mark) => mark === undefined) ? [] : [[card.id, ...marks]];
    }),
  ]);
}
