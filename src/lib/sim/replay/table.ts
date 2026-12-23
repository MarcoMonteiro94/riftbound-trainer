/**
 * A mesa de um estado do replay (#1424). Com as mãos abertas, a projeção de
 * espectador; com a do oponente escondida, a projeção do assento de baixo, de
 * modo que a carta escondida não chega à tela.
 */

import { freeze } from "immer";
import { buildTableView, type TableView } from "@/lib/sim/client/table-view";
import type { SeatNames } from "@/lib/sim/client/seat-names";
import type { CardDefinitionMap, GameState, Seat } from "@/lib/sim/engine";
import { projectSpectatorState, projectState } from "@/lib/sim/engine/projection";
import type { MatchReplay } from "./format";

export function replayTable(
  state: GameState,
  {
    replay,
    defs,
    names,
    viewer,
    openHands,
  }: {
    readonly replay: MatchReplay;
    readonly defs: CardDefinitionMap;
    readonly names: SeatNames;
    /** O assento de baixo. */
    readonly viewer: Seat;
    readonly openHands: boolean;
  },
) {
  // Congelada, a projeção aproveita o cálculo dos passivos por estado (#599): sem isso cada
  // carta da mesa refaz todos, e guardar os passos (#1440) leva segundos.
  const view = freeze(openHands ? projectSpectatorState(state) : projectState(state, viewer), true);
  return {
    view,
    table: buildTableView(view, defs, viewer, undefined, {
      spectator: true,
      seatNames: names,
      cosmetics: replay.cosmetics ?? undefined,
      cardArts: replay.cardArts ?? undefined,
    }),
  };
}

/** Tudo que a tela precisa de um passo: a mesa, o item de cima da Chain e quem venceu. */
export interface ReplayFrame {
  readonly table: TableView;
  /** Nome da carta do item de cima da Chain: a mesa não o desenha. */
  readonly chain: string | null;
  readonly winner: Seat | null;
}

export function replayFrame(
  state: GameState,
  options: Parameters<typeof replayTable>[1],
): ReplayFrame {
  const { view, table } = replayTable(state, options);
  const source = view.chain.items.at(-1)?.sourceId;
  const name =
    source === undefined ? undefined : options.defs[view.cards[source]?.defId ?? ""]?.name;
  return {
    table,
    chain: name ?? null,
    winner: view.status.kind === "finished" ? view.status.winner : null,
  };
}
