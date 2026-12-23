/**
 * A mesa de um estado do replay (#1424). Com as mãos abertas, a projeção de
 * espectador; com a do oponente escondida, a projeção do assento de baixo, de
 * modo que a carta escondida não chega à tela.
 */

import { buildTableView } from "@/lib/sim/client/table-view";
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
  const view = openHands ? projectSpectatorState(state) : projectState(state, viewer);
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
