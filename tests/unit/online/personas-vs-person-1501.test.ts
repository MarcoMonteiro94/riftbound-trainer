/**
 * #1501: contra uma pessoa a persona joga com força máxima (sem erro proposital e sem
 * desistir), e quem enfrenta pessoas sai dos decks mais fortes. Mesas de personas não mudam.
 */
import { describe, expect, it, vi } from "vitest";
import { botRng, createHeuristicBot, heuristicBot, type BotInput } from "@/lib/sim/ai";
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
  createStrongBot,
  drainSearch,
  findPersona,
  heuristicPersonaPlayer,
  nextVersion,
  openPersonaBrain,
  personaActionableCount,
  PERSONA_STRENGTH,
  PERSONAS,
  pickPersona,
  searchPersonaIntent,
  STRONG_DECKS,
  strengthOf,
  strongestPersonas,
  type Persona,
} from "@/server/online/personas";
import { PersonaProfiles } from "@/server/online/persona-profiles";
import type { ActiveRoom } from "@/server/online/room-types";
import { harness, NOON, record, seedMeta, TestConnection, V } from "./personas-server-support";
import { TEST_NICKS } from "./persona-test-nicks";

// As seeds de partida (4 bytes) viram um contador: o que as partidas abaixo provam depende
// dos estados por onde passam, e com seed sorteada o teste falhava por sorte na main.
const seeds = vi.hoisted(() => ({ next: 1501 }));
vi.mock("node:crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:crypto")>();
  const randomBytes = (size: number): Buffer => {
    if (size !== 4) return actual.randomBytes(size);
    const bytes = Buffer.alloc(4);
    bytes.writeUInt32BE((seeds.next += 1));
    return bytes;
  };
  return { ...actual, default: { ...actual, randomBytes }, randomBytes };
});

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
  const clean = createHeuristicBot(WEAK.style);

  it("plays its style without noise on the measured deck, whatever the skill", () => {
    const brain = openPersonaBrain(heuristicPersonaPlayer, WEAK, context(WEAK, true, 0.9));
    for (const input of inputs) {
      expect(drainSearch(brain.search(input))).toEqual(clean.choose(input));
    }
  });

  it("plays the default weights without noise on another deck", () => {
    const other = TOURNAMENT_DECKS.find((deck) => deck.id !== WEAK.tournamentDeckId)!;
    expect(createStrongBot(WEAK, tournamentDeckConfig(other))).toBe(heuristicBot);
  });

  it("keeps the style and the mistakes at persona tables", () => {
    const brain = openPersonaBrain(heuristicPersonaPlayer, WEAK, context(WEAK, false, 0.9));
    const today = createPersonaChooser(WEAK);
    for (const input of inputs) {
      expect(drainSearch(brain.search(input))).toEqual(today.choose(input));
    }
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
    const player = heuristicPersonaPlayer;
    expect(choosePersonaIntent(behind, quitter, "m", player).type).toBe("concede");
    const brain = openPersonaBrain(player, quitter, context(quitter, true, 0));
    expect(drainSearch(searchPersonaIntent(behind, quitter, "m", brain, true)).type).not.toBe(
      "concede",
    );
  });
});

describe("#1501 quem enfrenta pessoas", () => {
  const deckOf = (who: Persona) => who.tournamentDeckId;
  const rate = (who: Persona) => strengthOf(who.id, deckOf(who));
  const group = strongestPersonas(PERSONAS, deckOf, PERSONAS);
  const ids = (list: readonly Persona[]) => new Set(list.map((who) => who.id));
  const draws = (busy: readonly Persona[] = [], lastPersonaId?: string): Persona[] =>
    Array.from({ length: 24 * 40 }, (_, i) =>
      pickPersona({
        personas: PERSONAS,
        now: (i % 24) * 3_600_000,
        deckOf,
        busyPersonaIds: busy.map((who) => who.id),
        random: () => ((i * 7) % 40) / 40,
        ...(lastPersonaId === undefined ? {} : { lastPersonaId }),
      })!,
    );
  /** As de maior taxa entre as de fora do grupo. */
  const next = (() => {
    const rest = PERSONAS.filter((who) => !group.includes(who));
    const top = Math.max(...rest.map(rate));
    return ids(rest.filter((who) => rate(who) === top));
  })();

  it("measures every persona on its catalog deck and every tournament deck", () => {
    expect(PERSONA_STRENGTH.personas.map((row) => `${row.id} ${row.deckId}`).sort()).toEqual(
      PERSONAS.map((who) => `${who.id} ${who.tournamentDeckId}`).sort(),
    );
    expect(PERSONA_STRENGTH.decks.map((row) => row.deckId).sort()).toEqual(
      TOURNAMENT_DECKS.map((deck) => deck.id).sort(),
    );
  });

  it("forms the same group the table lists, over at least four decks", () => {
    expect(ids(group)).toEqual(new Set(PERSONA_STRENGTH.strong));
    expect(new Set(group.map(deckOf)).size).toBeGreaterThanOrEqual(STRONG_DECKS);
    expect(group.length).toBeLessThan(PERSONAS.length);
  });

  it("draws only from the group, covering its decks", () => {
    const drawn = draws();
    expect(drawn.every((who) => group.includes(who))).toBe(true);
    expect(new Set(drawn.map(deckOf))).toEqual(new Set(group.map(deckOf)));
  });

  it("never repeats the last persona faced", () => {
    const last = group[0]!.id;
    expect(ids(draws([], last))).not.toContain(last);
  });

  it("stays in the group while anyone of it is free", () => {
    const [only, ...others] = group;
    expect(ids(draws(others))).toEqual(ids([only!]));
  });

  it("takes the next strongest when the whole group is busy", () => {
    expect(ids(draws(group))).toEqual(next);
  });

  it("leaves the group before repeating the last persona", () => {
    const [only, ...others] = group;
    expect(ids(draws(others, only!.id))).toEqual(next);
  });

  it("repeats the last persona only when nobody else is free", () => {
    const last = PERSONAS[0]!;
    expect(ids(draws(PERSONAS.slice(1), last.id))).toEqual(ids([last]));
  });

  it("goes by the deck each persona plays now", () => {
    const mover = group[0]!;
    const weakest = [...PERSONA_STRENGTH.decks].sort((a, b) => a.winRate - b.winRate)[0]!.deckId;
    const moved = (who: Persona) => (who.id === mover.id ? weakest : deckOf(who));
    expect(ids(strongestPersonas(PERSONAS, moved, PERSONAS))).not.toContain(mover.id);
  });

  it("does not move to a weaker deck on the way to a person", async () => {
    // #1524: a da Vex é a única do deck dela e por isso não troca: vale a mais forte de um
    // deck com três.
    const strongest = [...group]
      .filter((p) => PERSONAS.filter((o) => o.tournamentDeckId === p.tournamentDeckId).length >= 3)
      .sort((a, b) => rate(b) - rate(a))[0]!;
    const who = { ...strongest, loyalty: 0 };
    const home = TOURNAMENT_DECKS.find((deck) => deck.id === who.tournamentDeckId)!;
    const weaker = compatibleDecks(who.styleId)
      .filter((deck) => strengthOf(who.id, deck.id) < rate(who))
      .sort((a, b) => strengthOf(who.id, a.id) - strengthOf(who.id, b.id))[0]!;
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
 * jogada da persona tem de ser a do estilo dela sem ruído.
 */
async function drive(
  h: ReturnType<typeof harness>,
  person: TestConnection,
  room: ActiveRoom,
  moves: number,
): Promise<{ readonly checked: number; readonly unlikeToday: number }> {
  const today = createPersonaChooser(WEAK);
  const clean = createHeuristicBot(WEAK.style);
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
      const expected = clean.choose(input);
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
  /** Partidas sempre iguais: seed fixada acima e ids em sequência (o erro sai do id). */
  const server = () => {
    seeds.next = 1501;
    let matches = 0;
    return harness(store(), () => {}, {
      personaCatalog: [WEAK],
      newMatchId: () => `00000000-0000-4000-8000-${String((matches += 1)).padStart(12, "0")}`,
    });
  };

  it("plays every move of a match against a person without mistakes", async () => {
    const h = server();
    const room = await h.play();
    expect(room.seed).toBe(1502);
    const { checked, unlikeToday } = await drive(h, h.connection, room, 60);
    expect(checked).toBeGreaterThan(20);
    // O teste só vale se a persona de hoje jogaria diferente em algum desses estados.
    expect(unlikeToday).toBeGreaterThan(0);
  }, 60_000);

  it("plays game 2 of a best of 3 the same way", async () => {
    const h = server();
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
    expect(room.seed).toBe(1503);
    const { checked, unlikeToday } = await drive(h, person, room, 40);
    expect(checked).toBeGreaterThan(10);
    expect(unlikeToday).toBeGreaterThan(0);
  }, 60_000);
});
