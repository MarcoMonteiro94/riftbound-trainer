/** Partida real bot × bot no formato que a lista do admin lê (#1362). */
import type { LiveTableRow } from "@/lib/db/persona-matches";
import { playMatch, randomBot } from "@/lib/sim/ai";
import { getCardCatalog, deckListToConfig, TOURNAMENT_DECKS } from "@/lib/sim/cards";
import type { GameConfigInput, Intent } from "@/lib/sim/engine";
import { reconstructDefs } from "@/server/online/room-support";

export function playedRow(seed: number, maxSteps: number, matchId = "match-1") {
  const catalog = getCardCatalog();
  const deckLists = { p1: TOURNAMENT_DECKS[0]!, p2: TOURNAMENT_DECKS[1]! };
  const config: GameConfigInput = {
    seed,
    mode: "duel",
    players: {
      p1: deckListToConfig(deckLists.p1, catalog).config,
      p2: deckListToConfig(deckLists.p2, catalog).config,
    },
    setup: "interactive",
  };
  const result = playMatch(
    config,
    reconstructDefs(deckLists),
    { p1: randomBot, p2: randomBot },
    { maxSteps },
  );
  const row: LiveTableRow = {
    code: "ABCD2345",
    mode: "ranked",
    seats: {
      p1: { name: "Kuroz7", tokenHash: "x", personaId: "kuroz7" },
      p2: { name: "Alice", tokenHash: "y" },
    },
    matchId,
    config,
    deckLists,
    deckMeta: null,
    intents: result.log as Intent[],
    createdAt: new Date("2032-04-10T12:00:00Z"),
  };
  return { row, result };
}
