/**
 * #1501: contra uma pessoa a persona joga com força máxima (sem erro proposital e sem
 * desistir), e quem enfrenta pessoas sai dos decks mais fortes. Mesas de personas não mudam.
 */
import { describe, expect, it } from "vitest";
import {
  botRng,
  createHeuristicBot,
  DEFAULT_HEURISTIC_WEIGHTS,
  heuristicBot,
  type BotInput,
} from "@/lib/sim/ai";
import { TOURNAMENT_DECKS, tournamentDeckConfig, tournamentDeckDefinitions } from "@/lib/sim/cards";
import {
  applyIntent,
  createGame,
  DEFAULT_RULES,
  legalIntents,
  type GameState,
} from "@/lib/sim/engine";
import { MemoryOnlineStore } from "@/lib/sim/online";
import {
  buildPersonaInput,
  catalogProfile,
  catalogVersion,
  choosePersonaIntent,
  compatibleDecks,
  createPersonaChooser,
  createPlannerBrain,
  DECK_STRENGTH,
  deckStrength,
  drainSearch,
  findPersona,
  heuristicPersonaPlayer,
  nextVersion,
  openPersonaBrain,
  personaActionableCount,
  PERSONAS,
  pickPersona,
  STRONG_DECKS,
  strongPersonaPlayer,
  type Persona,
} from "@/server/online/personas";
import { PersonaProfiles } from "@/server/online/persona-profiles";
import type { ActiveRoom } from "@/server/online/room-types";
import { playStrengthJob, scoreRows, strengthJobs } from "../../../tools/persona-deck-strength";
import { harness, NOON, record, seedMeta, TestConnection, V } from "./personas-server-support";
import { TEST_NICKS } from "./persona-test-nicks";

const persona = (id: string): Persona => findPersona(id)!;
/** A de menor habilidade do catálogo: a que mais erra hoje. */
const WEAK: Persona = { ...persona("gildedpawn"), activeHours: { startHour: 0, endHour: 24 } };

/** Decisões com 2+ opções de uma partida entre dois decks de torneio. */
function positions(who: Persona, limit: number): BotInput[] {
  const own = TOURNAMENT_DECKS.find((deck) => deck.id === who.tournamentDeckId)!;
  const foe = TOURNAMENT_DECKS.find((deck) => deck.id !== own.id)!;
  const defs = { ...tournamentDeckDefinitions(own), ...tournamentDeckDefinitions(foe) };
  let state: GameState = createGame(
    {
      seed: 1501,
      mode: "duel",
      players: { p1: tournamentDeckConfig(own), p2: tournamentDeckConfig(foe) },
      setup: "interactive",
    },
    defs,
    DEFAULT_RULES,
  );
  const inputs: BotInput[] = [];
  for (let step = 0; step < 600 && inputs.length < limit; step += 1) {
    if (state.status.kind === "finished") break;
    for (const seat of ["p1", "p2"] as const) {
      const legal = legalIntents(state, seat, defs, DEFAULT_RULES);
      if (personaActionableCount(legal) === 0) continue;
      const input = buildPersonaInput(state, seat, defs, who, {
        legal,
        rng: botRng(1501, seat, state.seq),
      });
      if (seat === "p1" && personaActionableCount(legal) > 1) inputs.push(input);
      state = applyIntent(state, heuristicBot.choose(input), defs, DEFAULT_RULES).state;
      break;
    }
  }
  return inputs;
}

const context = (who: Persona, againstPerson: boolean, errorRate: number) => ({
  matchId: "m-1501",
  profile: { ...catalogProfile(who), errorRate },
  againstPerson,
});

describe("#1501 sem erro contra pessoa", () => {
  const inputs = positions(WEAK, 60);

  it("plays the clean default heuristic against a person, whatever the skill", () => {
    const brain = openPersonaBrain(heuristicPersonaPlayer, WEAK, context(WEAK, true, 0.9));
    for (const input of inputs) {
      expect(drainSearch(brain.search(input))).toEqual(heuristicBot.choose(input));
    }
    expect(strongPersonaPlayer.choose(inputs[0]!, WEAK)).toEqual(heuristicBot.choose(inputs[0]!));
  });

  it("keeps the style and the mistakes at persona tables", () => {
    const brain = openPersonaBrain(heuristicPersonaPlayer, WEAK, context(WEAK, false, 0.9));
    const today = createPersonaChooser(WEAK);
    for (const input of inputs) {
      expect(drainSearch(brain.search(input))).toEqual(today.choose(input));
    }
    const clean = createHeuristicBot(DEFAULT_HEURISTIC_WEIGHTS);
    expect(
      inputs.some(
        (input) => JSON.stringify(today.choose(input)) !== JSON.stringify(clean.choose(input)),
      ),
    ).toBe(true);
  });

  it("never slips with the planner against a person", () => {
    const always = createPlannerBrain(WEAK, context(WEAK, true, 1));
    const never = createPlannerBrain(WEAK, context(WEAK, true, 0));
    for (const input of inputs.slice(0, 12)) {
      expect(drainSearch(always.search(input))).toEqual(drainSearch(never.search(input)));
    }
  }, 60_000);

  it("does not give up a match against a person, only at a table", () => {
    const quitter = { ...WEAK, surrenderChance: 1 };
    const input = inputs.at(-1)!;
    const points = (seat: "p1" | "p2") => (seat === input.seat ? 0 : 7);
    const behind: BotInput = {
      ...input,
      legal: [...input.legal, { type: "concede", seat: input.seat }],
      view: {
        ...input.view,
        turn: { ...input.view.turn, turnPlayer: input.seat },
        players: {
          p1: { ...input.view.players.p1, points: points("p1") },
          p2: { ...input.view.players.p2, points: points("p2") },
        },
      },
    };
    expect(choosePersonaIntent(behind, quitter, "m", strongPersonaPlayer).type).toBe("concede");
    expect(choosePersonaIntent(behind, quitter, "m", strongPersonaPlayer, true).type).not.toBe(
      "concede",
    );
  });
});

describe("#1501 quem enfrenta pessoas", () => {
  const deckOf = (who: Persona) => who.tournamentDeckId;
  const order = TOURNAMENT_DECKS.map((deck) => deck.id).sort(
    (a, b) => deckStrength(b) - deckStrength(a),
  );
  const strong = new Set(order.slice(0, STRONG_DECKS));
  const onDeck = (deckId: string) => PERSONAS.filter((who) => deckOf(who) === deckId);
  const draws = (busy: readonly string[] = [], lastPersonaId?: string): Persona[] =>
    Array.from({ length: 24 * 40 }, (_, i) =>
      pickPersona({
        personas: PERSONAS,
        now: (i % 24) * 3_600_000,
        deckOf,
        busyPersonaIds: busy,
        random: () => ((i * 7) % 40) / 40,
        ...(lastPersonaId === undefined ? {} : { lastPersonaId }),
      })!,
    );
  const decksOf = (list: readonly Persona[]) => new Set(list.map(deckOf));

  it("has a measured strength for every tournament deck", () => {
    expect(Object.keys(DECK_STRENGTH).sort()).toEqual([...order].sort());
    expect(STRONG_DECKS).toBe(4);
  });

  it("draws only from the strongest decks, covering all four", () => {
    expect(decksOf(draws())).toEqual(strong);
  });

  it("never repeats the last persona faced", () => {
    const last = draws()[0]!.id;
    expect(draws([], last).map((who) => who.id)).not.toContain(last);
  });

  it("stays in the group while anyone of it is free", () => {
    const busy = onDeck(order[0]!).map((who) => who.id);
    expect(decksOf(draws(busy))).toEqual(new Set(order.slice(1, STRONG_DECKS)));
  });

  it("takes the next strongest deck when the whole group is busy", () => {
    const busy = [...strong].flatMap(onDeck).map((who) => who.id);
    expect(decksOf(draws(busy))).toEqual(new Set([order[STRONG_DECKS]]));
  });

  it("leaves the group before repeating the last persona", () => {
    const group = [...strong].flatMap(onDeck);
    const [only, ...rest] = group;
    const chosen = draws(
      rest.map((who) => who.id),
      only!.id,
    );
    expect(decksOf(chosen)).toEqual(new Set([order[STRONG_DECKS]]));
  });

  it("repeats the last persona only when nobody else is free", () => {
    const busy = PERSONAS.slice(1).map((who) => who.id);
    expect(draws(busy, PERSONAS[0]!.id)[0]).toBe(PERSONAS[0]);
  });

  it("goes by the deck each persona plays now", () => {
    const mover = onDeck(order[0]!)[0]!;
    const moved = (who: Persona) => (who.id === mover.id ? order.at(-1)! : deckOf(who));
    const chosen = Array.from({ length: 40 }, (_, i) =>
      pickPersona({ personas: PERSONAS, now: 0, deckOf: moved, random: () => i / 40 }),
    );
    expect(chosen.map((who) => who!.id)).not.toContain(mover.id);
  });

  it("does not move to a weaker deck on the way to a person", async () => {
    const who = { ...onDeck(order[0]!)[0]!, loyalty: 0 };
    const home = TOURNAMENT_DECKS.find((deck) => deck.id === who.tournamentDeckId)!;
    const weaker = compatibleDecks(who.styleId)
      .filter((deck) => deckStrength(deck.id) < deckStrength(home.id))
      .sort((a, b) => deckStrength(a.id) - deckStrength(b.id))[0]!;
    const prepared = async (againstPerson: boolean) => {
      const store = new MemoryOnlineStore({ personaNicks: TEST_NICKS, now: () => NOON });
      await store.appendPersonaVersion(
        nextVersion(who, catalogVersion(who), { deckId: home.id, reason: "test" }, 0),
      );
      await seedMeta(store, weaker.legend, home.legend);
      for (let i = 0; i < 40; i += 1) {
        await record(store, {
          p1Legend: weaker.legend,
          p2Legend: home.legend,
          winner: "p1",
          p2PersonaId: who.id,
        });
      }
      const profiles = new PersonaProfiles({
        store,
        now: () => NOON,
        schedule: () => ({ cancel: () => {} }),
        logger: { info: () => {}, warn: () => {}, error: () => {} },
        onError: (error) => {
          throw error;
        },
      });
      return (await profiles.prepare(who, againstPerson)).deckId;
    };
    expect(await prepared(false)).toBe(weaker.id);
    expect(await prepared(true)).toBe(home.id);
  });
});

/**
 * Joga a sala até `moves` decisões da persona (p2); a pessoa (p1) joga pela heurística. Cada
 * jogada da persona tem de ser a da heurística limpa.
 */
async function drive(
  h: ReturnType<typeof harness>,
  person: TestConnection,
  room: ActiveRoom,
  moves: number,
): Promise<{ readonly checked: number; readonly unlikeToday: number }> {
  const today = createPersonaChooser(WEAK);
  const matchId = room.session!.matchId;
  let checked = 0;
  let unlikeToday = 0;
  for (let step = 0; step < 400 && checked < moves && room.status === "playing"; step += 1) {
    const session = room.session!;
    if (session.matchId !== matchId) break;
    const theirs = session.legalFor("p2");
    if (personaActionableCount(theirs) > 0) {
      const input = buildPersonaInput(session.state, "p2", session.defs, WEAK, {
        matchId,
        legal: theirs,
      });
      const played = session.reconstructIntents().length;
      await h.advance(100);
      const expected = heuristicBot.choose(input);
      expect(session.reconstructIntents()[played]).toMatchObject(expected);
      checked += 1;
      if (JSON.stringify(today.choose(input)) !== JSON.stringify(expected)) unlikeToday += 1;
      continue;
    }
    const mine = session.legalFor("p1");
    if (personaActionableCount(mine) === 0) {
      await h.advance(100);
      continue;
    }
    const input = buildPersonaInput(session.state, "p1", session.defs, WEAK, {
      matchId: "person",
      legal: mine,
    });
    await h.manager.handleMessage(person, {
      type: "intent",
      v: V,
      intentId: `person-${matchId}-${step}`,
      expectedSeq: session.seq,
      intent: heuristicBot.choose(input),
    });
    await h.manager.drain();
  }
  return { checked, unlikeToday };
}

describe("#1501 no servidor", () => {
  const store = () => new MemoryOnlineStore({ personaNicks: TEST_NICKS, now: () => NOON });

  it("plays every move of a match against a person without mistakes", async () => {
    const h = harness(store(), () => {}, { personaCatalog: [WEAK] });
    const room = await h.play();
    const { checked, unlikeToday } = await drive(h, h.connection, room, 60);
    expect(checked).toBeGreaterThan(20);
    // O teste só vale se a persona de hoje jogaria diferente em algum desses estados.
    expect(unlikeToday).toBeGreaterThan(0);
  }, 60_000);

  it("plays game 2 of a best of 3 the same way", async () => {
    const h = harness(store(), () => {}, { personaCatalog: [WEAK] });
    const person = Object.assign(new TestConnection("series"), { series: true });
    await h.manager.handleMessage(person, {
      type: "queue",
      v: V,
      action: "join",
      name: "Sam",
      deck: { kind: "starter", id: "annie" },
      bestOf: 3,
    });
    await h.advance(0);
    const room = [...h.manager.runtime.roomsByCode.values()].at(-1)!;
    const first = room.session!.matchId;
    await h.manager.handleMessage(person, {
      type: "intent",
      v: V,
      intentId: "give-up",
      expectedSeq: room.session!.seq,
      intent: { type: "concede", seat: "p1" },
    });
    await h.manager.handleMessage(person, { type: "seriesReady", v: V, game: 2, swaps: [] });
    await h.advance(1_000);
    expect(room.session!.matchId).not.toBe(first);
    const { checked, unlikeToday } = await drive(h, person, room, 40);
    expect(checked).toBeGreaterThan(10);
    expect(unlikeToday).toBeGreaterThan(0);
  }, 60_000);
});

describe("#1501 régua de força", () => {
  it("plays each seed on both seats and scores both decks", () => {
    const jobs = strengthJobs("decks", 1, 1501);
    expect(jobs).toHaveLength(28 * 2);
    expect(jobs[0]!.seed).toBe(jobs[1]!.seed);
    expect([jobs[0]!.seatOfA, jobs[1]!.seatOfA]).toEqual(["p1", "p2"]);
    const row = playStrengthJob("decks", jobs[0]!);
    expect(row).toEqual(playStrengthJob("decks", jobs[0]!));
    expect(scoreRows([{ ...row, aWon: true }])).toEqual([
      { id: row.a, wins: 1, games: 1 },
      { id: row.b, wins: 0, games: 1 },
    ]);
  }, 60_000);

  it("compares the player against a person with the persona of today", () => {
    const jobs = strengthJobs("today", 1, 1501);
    expect(jobs).toHaveLength(PERSONAS.length * 2);
    const row = playStrengthJob("today", jobs[0]!);
    expect(typeof row.aWon).toBe("boolean");
    expect(scoreRows([row])).toEqual([{ id: row.a, wins: row.aWon ? 1 : 0, games: 1 }]);
  }, 60_000);
});
