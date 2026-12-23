/**
 * Gera os passos guardados de um replay (#1440). Roda onde as regras são as da
 * partida: no servidor, no fim dela, ou no backfill a partir do checkout da
 * versão em que foi jogada.
 */

// Primeiro: carrega o motor pela ordem que o ciclo de imports dele aceita.
import { describeLines, marksOf } from "./describe";
import { resolveSeatNames } from "@/lib/sim/client/seat-names";
import { applyIntent } from "@/lib/sim/engine/apply-intent";
import { createGame } from "@/lib/sim/engine/create-game";
import { hashState } from "@/lib/sim/engine/hash";
import { DEFAULT_RULES } from "@/lib/sim/engine/rules";
import type { CardDefinitionMap, GameEvent, GameState, Seat } from "@/lib/sim/engine";
import type { MatchReplay } from "./format";
import { FROZEN_REPLAY_VERSION, type FrozenReplay, type FrozenStep } from "./frozen";
import { replayFrame } from "./table";
import { tableKey } from "./table-changes";
import type { ReplayMark, ReplayStep } from "./timeline";

/**
 * `null` quando refazer a partida não dá os mesmos checkpoints e o mesmo estado
 * final: nunca guardamos uma partida diferente da jogada.
 */
export async function freezeReplay(
  replay: MatchReplay,
  defs: CardDefinitionMap,
  { pause }: { readonly pause?: () => Promise<void> } = {},
): Promise<FrozenReplay | null> {
  const names = resolveSeatNames(replay.players);
  const expected = new Map(replay.checkpoints.map(({ step, hash }) => [step, hash]));
  const steps: FrozenStep[] = [];
  const marks: ReplayMark[] = [];
  let table = "";

  const push = (
    state: GameState,
    before: GameState,
    events: readonly GameEvent[],
    seat: Seat | null,
    type: ReplayStep["type"],
  ): boolean => {
    const index = steps.length;
    const hash = expected.get(index);
    if (hash !== undefined && hashState(state) !== hash) return false;
    const previous = table;
    table = tableKey(state, defs);
    const frame = (viewer: Seat, openHands: boolean) =>
      replayFrame(state, { replay, defs, names, viewer, openHands });
    const p1 = frame("p1", true);
    const lines = (viewer: Seat, playerNames: Partial<Record<Seat, string>>) =>
      describeLines(before, state, events, { defs, viewer, playerNames });
    steps.push({
      turn: state.turn.number,
      seat,
      type,
      score: { p1: state.players.p1.points, p2: state.players.p2.points },
      changesTable: table !== previous,
      chain: p1.chain,
      winner: p1.winner,
      lines: {
        p1: lines("p1", { p2: replay.players.p2 }),
        p2: lines("p2", { p1: replay.players.p1 }),
        spectator: lines("p1", names),
      },
      tables: {
        p1: [p1.table, frame("p1", false).table],
        p2: [frame("p2", true).table, frame("p2", false).table],
      },
    });
    marks.push(
      ...marksOf(index, events, { p1: before.players.p1.points, p2: before.players.p2.points }),
    );
    return true;
  };

  let state = createGame(replay.config, defs, DEFAULT_RULES);
  if (!push(state, state, [], null, "start")) return null;
  for (const input of replay.intents) {
    const result = applyIntent(state, input, defs, DEFAULT_RULES);
    if (!push(result.state, state, result.events, result.intent.seat, result.intent.type)) {
      return null;
    }
    state = result.state;
    // Um passo monta as mesas de todos: devolve o loop depois de cada um.
    await pause?.();
  }
  if (hashState(state) !== replay.finalHash) return null;
  return { v: FROZEN_REPLAY_VERSION, marks, steps };
}
