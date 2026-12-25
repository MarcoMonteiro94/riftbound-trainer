/** #1521: o planejador não desiste em silêncio contra um deck fora da lista de torneio. */
import { produce } from "immer";
import { describe, expect, it } from "vitest";
import { botInput, botRng } from "@/lib/sim/ai/bot";
import { heuristicBot, type BotInput } from "@/lib/sim/ai";
import {
  findTournamentDeck,
  tournamentDeckConfig,
  tournamentDeckDefinitions,
} from "@/lib/sim/cards";
import {
  applyIntent,
  createGame,
  legalIntents,
  SEATS,
  type DeckConfig,
  type GameState,
} from "@/lib/sim/engine";
import { MemoryOnlineStore } from "@/lib/sim/online";
import {
  catalogProfile,
  createPlannerBrain,
  drainSearch,
  personasByDeck,
  type PersonaPlayer,
  type PersonaSeatContext,
  type SearchFallback,
} from "@/server/online/personas";
import { harness, PERSONA } from "./personas-server-support";
import { TEST_NICKS } from "./persona-test-nicks";

const persona = personasByDeck("kennen-heart-of-the-tempest")[0]!;
const own = findTournamentDeck("kennen-heart-of-the-tempest")!;
/** A lista de torneio do Sett, o palpite, não tem nenhuma carta com Hidden. */
const other = findTournamentDeck("sett-the-boss")!;
const DEFS = { ...tournamentDeckDefinitions(own), ...tournamentDeckDefinitions(other) };

/** O estado no primeiro Main da persona (p2) a partir do turno 4. */
function personaTurn(person: DeckConfig): GameState {
  let state = createGame(
    { seed: 1521, mode: "duel", players: { p1: person, p2: tournamentDeckConfig(own) } },
    DEFS,
  );
  for (let step = 0; step < 600; step += 1) {
    const { turn, pendingDecision, chain, showdown } = state;
    const open = chain.items.length === 0 && showdown === null && pendingDecision === null;
    if (turn.number >= 4 && turn.turnPlayer === "p2" && turn.phase === "main" && open) {
      return state;
    }
    const seat = SEATS.find((candidate) =>
      legalIntents(state, candidate, DEFS).some((intent) => intent.type !== "concede"),
    )!;
    const input = botInput(state, seat, DEFS, { rng: botRng(1521, seat, state.seq) });
    state = applyIntent(state, heuristicBot.choose(input), DEFS).state;
  }
  throw new Error("the persona never got an open turn");
}

/** A decisão da persona e quantas jogadas ela simulou (a heurística não simula nenhuma). */
function simulated(state: GameState): number {
  const brain = createPlannerBrain(persona, {
    matchId: "m1521",
    profile: catalogProfile(persona),
    againstPerson: true,
  });
  const input: BotInput = botInput(state, "p2", DEFS, { rng: botRng(1521, "p2", state.seq) });
  const search = brain.search(input);
  let plays = 0;
  while (!search.next().done) plays += 1;
  return plays;
}

describe("#1521 the planner keeps searching against an unexpected deck", () => {
  it("plans with an opponent's Facedown card and a guess without Hidden", () => {
    const base = personaTurn(tournamentDeckConfig(other));
    expect(simulated(base)).toBeGreaterThan(0);
    const card = base.players.p1.hand[0]!;
    const state = produce(base, (draft) => {
      draft.players.p1.hand = draft.players.p1.hand.filter((id) => id !== card);
      draft.battlefields[0]!.facedown = card;
    });
    expect(simulated(state)).toBeGreaterThan(0);
  });

  it("plans against a Main Deck larger than the guess", () => {
    const list = tournamentDeckConfig(other);
    const bigger = { ...list, mainDeck: [...list.mainDeck, ...list.mainDeck.slice(0, 8)] };
    expect(simulated(personaTurn(bigger))).toBeGreaterThan(0);
  });
});

describe("#1521 a search that gives up says why", () => {
  const decide = (state: GameState, context: Partial<PersonaSeatContext>) => {
    const seen: SearchFallback[] = [];
    const brain = createPlannerBrain(persona, {
      matchId: "m1521",
      profile: catalogProfile(persona),
      againstPerson: true,
      onFallback: (fallback) => seen.push(fallback),
      ...context,
    });
    drainSearch(brain.search(botInput(state, "p2", DEFS, { rng: botRng(1521, "p2", state.seq) })));
    return seen;
  };

  it("reports the reason and the seq, and nothing for a search that ran", () => {
    const state = personaTurn(tournamentDeckConfig(other));
    expect(decide(state, {})).toEqual([]);
    // Um deck próprio que não é o da partida: o estado não se reconstrói.
    expect(decide(state, { ownDeck: tournamentDeckConfig(other) })).toEqual([
      { seq: state.seq, reason: "determinize", detail: expect.stringContaining("p2") },
    ]);
  });

  it("logs it on the server, with the persona id and no nick", async () => {
    const player: PersonaPlayer = {
      name: "gives up",
      choose: (input) => heuristicBot.choose(input),
      open: (_persona, context) => ({
        *search(input) {
          context.onFallback?.({ seq: input.view.seq, reason: "no_plan" });
          return heuristicBot.choose(input);
        },
      }),
    };
    const store = new MemoryOnlineStore({ personaNicks: TEST_NICKS });
    const server = harness(store, undefined, { personaPlayer: player });
    await server.play();
    await server.advance(60_000);
    const logged = server.logs.filter((entry) => entry.event === "persona_search_fallback");
    expect(logged[0]?.fields).toMatchObject({
      personaId: PERSONA.id,
      reason: "no_plan",
      seq: expect.any(Number),
    });
    expect(JSON.stringify(logged)).not.toContain(TEST_NICKS[PERSONA.id]);
  });
});
