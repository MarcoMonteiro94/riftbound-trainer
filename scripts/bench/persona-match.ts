/**
 * Uma partida persona x persona determinística (#1453): o índice fixa as duas
 * personas, o match id e a seed. Usada pelo bench `persona-moves.ts` e pelo
 * teste de equivalência.
 */

import { createHash } from "node:crypto";
import { tournamentDeckConfig, tournamentDeckDefinitions } from "@/lib/sim/cards";
import type { IntentInput, Seat } from "@/lib/sim/engine";
import { MatchSession } from "@/lib/sim/online";
import {
  buildPersonaInput,
  drainSearch,
  heuristicPersonaPlayer,
  openPersonaBrain,
  PERSONAS,
  catalogProfile,
  personaActionableCount,
  personaTournamentDeck,
  searchPersonaIntent,
  stableHash32,
  type Persona,
} from "@/server/online/personas";

/** Teto de jogadas: partidas de heurística terminam bem antes. */
const MAX_MOVES = 3000;

export interface PersonaMatchRun {
  readonly personas: Readonly<Record<Seat, string>>;
  readonly moves: number;
  readonly finished: boolean;
  /** SHA-256 da sequência de intents aplicadas, na ordem. */
  readonly hash: string;
}

/** As 24 personas em p1, com o oponente girando a cada volta. */
export function personaPair(index: number): Readonly<Record<Seat, Persona>> {
  const count = PERSONAS.length;
  const p1 = index % count;
  const offset = 1 + ((Math.floor(index / count) * 5) % (count - 1));
  return { p1: PERSONAS[p1]!, p2: PERSONAS[(p1 + offset) % count]! };
}

export interface PersonaMatchOptions {
  /** Chamado em cada estado antes da jogada (o teste compara os legais). */
  readonly onState?: (session: MatchSession) => void;
  readonly maxMoves?: number;
}

export function playPersonaMatch(
  index: number,
  options: PersonaMatchOptions = {},
): PersonaMatchRun {
  const personas = personaPair(index);
  const matchId = `bench-1453-${index}`;
  const decks = {
    p1: personaTournamentDeck(personas.p1),
    p2: personaTournamentDeck(personas.p2),
  };
  const session = MatchSession.fromConfig(
    {
      seed: stableHash32(matchId),
      mode: "duel",
      players: { p1: tournamentDeckConfig(decks.p1), p2: tournamentDeckConfig(decks.p2) },
      setup: "interactive",
    },
    { ...tournamentDeckDefinitions(decks.p1), ...tournamentDeckDefinitions(decks.p2) },
    undefined,
    { matchId },
  );
  const brains = {
    p1: openPersonaBrain(heuristicPersonaPlayer, personas.p1, {
      matchId,
      profile: catalogProfile(personas.p1),
    }),
    p2: openPersonaBrain(heuristicPersonaPlayer, personas.p2, {
      matchId,
      profile: catalogProfile(personas.p2),
    }),
  };
  const digest = createHash("sha256");
  let moves = 0;
  const limit = options.maxMoves ?? MAX_MOVES;
  while (session.state.status.kind !== "finished" && moves < limit) {
    options.onState?.(session);
    // Como o `sync` do servidor: os legais dos dois assentos a cada estado.
    const legal = { p1: session.legalFor("p1"), p2: session.legalFor("p2") };
    const seat: Seat = personaActionableCount(legal.p1) > 0 ? "p1" : "p2";
    if (personaActionableCount(legal[seat]) === 0) break;
    const persona = personas[seat];
    const input = buildPersonaInput(session.state, seat, session.defs, persona, {
      matchId,
      legal: legal[seat],
    });
    const intent: IntentInput = drainSearch(
      searchPersonaIntent(input, persona, matchId, brains[seat]),
    );
    const outcome = session.apply(seat, {
      intentId: `${matchId}:${moves}`,
      expectedSeq: session.seq,
      intent,
    });
    if (!outcome.ok) throw new Error(`${matchId}: ${outcome.code} ${outcome.message}`);
    digest.update(JSON.stringify(intent));
    digest.update("\n");
    moves += 1;
  }
  return {
    personas: { p1: personas.p1.id, p2: personas.p2.id },
    moves,
    finished: session.state.status.kind === "finished",
    hash: digest.digest("hex"),
  };
}
