/**
 * Placar e turno das mesas em andamento (#1362). `online_matches` guarda só as
 * jogadas, então o estado é refeito com `replay` e fica em memória por partida:
 * cada leitura aplica só as jogadas novas. O primeiro `replay` de uma partida
 * longa passa de 1 s, então `read` responde sem ele (`"pending"`) e `warm` o
 * faz depois da resposta. Partida que não dá para refazer sai sem placar, nunca
 * derruba a lista.
 */
import type { LiveTableRow } from "@/lib/db/persona-matches";
import type { LiveTable } from "@/lib/live-matches";
import { playerTurnNumber } from "@/lib/sim/client/turn-number";
import {
  DEFAULT_RULES,
  applyIntent,
  replay,
  type CardDefinitionMap,
  type GameState,
  type Seat,
} from "@/lib/sim/engine";
import { reconstructDefs } from "@/server/online/room-support";

type Cached =
  | { readonly state: GameState; readonly defs: CardDefinitionMap; readonly applied: number }
  | "broken";

const SETUP_PHASES: ReadonlySet<string> = new Set([
  "battlefield",
  "turnOrder",
  "mulligan",
  "ready",
]);

export function createLiveTableReader() {
  const cache = new Map<string, Cached>();

  function stateOf(row: LiveTableRow): GameState | null {
    const cached = cache.get(row.matchId);
    if (cached === "broken") return null;
    try {
      if (cached !== undefined && cached.applied <= row.intents.length) {
        let state = cached.state;
        for (const intent of row.intents.slice(cached.applied)) {
          state = applyIntent(state, intent, cached.defs, DEFAULT_RULES).state;
        }
        cache.set(row.matchId, { state, defs: cached.defs, applied: row.intents.length });
        return state;
      }
      const defs = reconstructDefs(row.deckLists);
      const { state } = replay(row.config, row.intents, defs);
      cache.set(row.matchId, { state, defs, applied: row.intents.length });
      return state;
    } catch (error) {
      cache.set(row.matchId, "broken");
      console.error("live_table_replay_failed", {
        matchId: row.matchId,
        name: error instanceof Error ? error.name : "unknown",
      });
      return null;
    }
  }

  return {
    /** Refaz as partidas ainda sem estado, uma por vez, liberando o processo entre elas. */
    async warm(rows: readonly LiveTableRow[]): Promise<void> {
      for (const row of rows) {
        if (cache.has(row.matchId)) continue;
        stateOf(row);
        await new Promise((resolve) => setImmediate(resolve));
      }
    },
    read(rows: readonly LiveTableRow[]): LiveTable[] {
      const live = new Set(rows.map((row) => row.matchId));
      for (const matchId of cache.keys()) if (!live.has(matchId)) cache.delete(matchId);
      return rows.map((row) => {
        const pending = !cache.has(row.matchId);
        const state = pending ? null : stateOf(row);
        const player = (seat: Seat) => ({
          nick: row.seats[seat]?.name ?? "Player",
          legend: row.deckMeta?.[seat]?.legend ?? null,
        });
        return {
          code: row.code,
          mode: row.mode === "ranked" ? "ranked" : "casual",
          players: { p1: player("p1"), p2: player("p2") },
          startedAt: row.createdAt.getTime(),
          progress: pending
            ? "pending"
            : state === null
              ? null
              : {
                  score: { p1: state.players.p1.points, p2: state.players.p2.points },
                  turn: SETUP_PHASES.has(state.turn.phase) ? null : playerTurnNumber(state.turn),
                },
        };
      });
    },
  };
}
