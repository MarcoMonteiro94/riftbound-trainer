/**
 * #1356: o perfil da persona é lido fora da fila de controle e com limite de
 * tempo, a busca de sala com pessoa passa na frente (e tem prazo) e o log mostra
 * o deck realmente usado.
 */
import { describe, expect, it } from "vitest";
import { findTournamentDeck } from "@/lib/sim/cards";
import { catalogProfile, type PersonaPlayer } from "@/server/online/personas";
import { TEST_NICKS } from "./persona-test-nicks";
import { PERSONA_PREPARE_TIMEOUT_MS } from "@/server/online/persona-profiles";
import { PERSONA_SEARCH_DEADLINE_MS, SearchQueue } from "@/server/online/search-queue";
import type { OnlineLogger } from "@/server/online/log";
import {
  harness,
  NOON,
  PERSONA,
  PERSONA_STARTS_SEED,
  record,
  seedLosingStreak,
  START_DECK,
  TestConnection,
} from "./personas-server-support";
import { MemoryOnlineStore, type LegendResult } from "@/lib/sim/online";

/** Store cujo banco nunca responde às leituras da persona. */
class HungStore extends MemoryOnlineStore {
  reads = 0;
  private hang<T>(): Promise<T> {
    this.reads += 1;
    return new Promise<T>(() => {});
  }
  override listPersonaVersions(): Promise<never> {
    return this.hang();
  }
  override personaRecentMatches(): Promise<never> {
    return this.hang();
  }
  override legendResults(): Promise<never> {
    return this.hang();
  }
}

class CountingStore extends MemoryOnlineStore {
  statsReads = 0;
  override async legendResults(season: string): Promise<LegendResult[]> {
    this.statsReads += 1;
    return super.legendResults(season);
  }
}

const turns = async (count = 20): Promise<void> => {
  for (let i = 0; i < count; i += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
};

const matched = (connection: TestConnection): boolean =>
  connection.messages.some((message) => message.type === "queue" && message.state === "matched");

describe("#1356 perfil da persona fora da fila de controle", () => {
  it("com o banco lento, Find match e pareamento entre pessoas não esperam", async () => {
    const store = new HungStore({ personaNicks: TEST_NICKS, now: () => NOON });
    const { manager, connection, join, fireDue } = harness(store, undefined, { tables: 1 });
    await join();
    fireDue();
    await turns();
    expect(store.reads).toBeGreaterThan(0);

    const bob = new TestConnection("bob");
    const carol = new TestConnection("carol");
    // Alice ainda espera a persona: a primeira pessoa que chegar joga com ela.
    await join(bob, "Bob");
    expect(matched(connection)).toBe(true);
    expect(matched(bob)).toBe(true);
    await join(carol, "Carol");
    expect(carol.messages.at(-1)).toMatchObject({ type: "queue", state: "waiting" });
    expect(manager.runtime.roomsByCode.size).toBe(1);
  });

  it("passado o limite, a persona entra com o catálogo", async () => {
    const store = new HungStore({ personaNicks: TEST_NICKS, now: () => NOON });
    const { manager, connection, join, advance, fireDue } = harness(store);
    await join();
    fireDue();
    await turns();
    expect(matched(connection)).toBe(false);
    await advance(PERSONA_PREPARE_TIMEOUT_MS);
    expect(matched(connection)).toBe(true);
    const room = [...manager.runtime.roomsByCode.values()][0]!;
    expect(room.resolvedDecks.p2!.summary.legend).toBe(START_DECK.legend);
    expect(room.seats.p2!.personaProfile).toEqual(catalogProfile(PERSONA));
    expect(room.record.seats.p2!.personaProfile).toEqual(catalogProfile(PERSONA));
  });

  it("só consulta as Estatísticas quando a troca de deck é possível", async () => {
    const few = new CountingStore({ personaNicks: TEST_NICKS, now: () => NOON });
    for (let i = 0; i < 11; i += 1) {
      await record(few, {
        p1Legend: "other",
        p2Legend: START_DECK.legend,
        winner: "p1",
        p2PersonaId: PERSONA.id,
      });
    }
    await harness(few).play();
    expect(few.statsReads).toBe(0);

    const many = new CountingStore({ personaNicks: TEST_NICKS, now: () => NOON });
    await seedLosingStreak(many);
    many.statsReads = 0;
    await harness(many).play();
    expect(many.statsReads).toBe(1);
  });
});

describe("#1356 busca: sala com pessoa na frente, com prazo", () => {
  function clockedQueue() {
    let time = 0;
    const steps: string[] = [];
    const queue = new SearchQueue({ sliceMs: 8, now: () => time, yieldToLoop: async () => {} });
    function* work(name: string, count: number): Generator<void, string, void> {
      for (let step = 0; step < count; step += 1) {
        time += 8;
        steps.push(name);
        yield;
      }
      return name;
    }
    return { queue, steps, work };
  }

  it("a busca urgente passa na frente da que já começou", async () => {
    const { queue, steps, work } = clockedQueue();
    const table = queue.run(() => work("table", 4));
    const waiting = queue.run(() => work("waiting", 1));
    const human = queue.run(() => work("human", 3), undefined, { urgent: true });
    await Promise.all([table, waiting, human]);
    expect(steps.slice(0, 3)).toEqual(["human", "human", "human"]);
    expect(steps.lastIndexOf("table")).toBeLessThan(steps.indexOf("waiting"));

    const late = clockedQueue();
    let urgent: Promise<unknown> = Promise.resolve();
    const running = late.queue.run(function* () {
      late.steps.push("table");
      urgent = late.queue.run(() => late.work("human", 2), undefined, { urgent: true });
      yield;
      return yield* late.work("table", 2);
    });
    await running;
    await urgent;
    expect(late.steps.indexOf("human")).toBeLessThan(late.steps.lastIndexOf("table"));
  });

  it("vencido o prazo, a busca é cancelada (rodando ou esperando)", async () => {
    const { queue, steps, work } = clockedQueue();
    const slow = queue.run(() => work("slow", 100), undefined, { deadlineMs: 40 });
    const behind = queue.run(() => work("behind", 1), undefined, { deadlineMs: 16 });
    await expect(behind).resolves.toBeNull();
    await expect(slow).resolves.toBeNull();
    expect(steps).not.toContain("behind");
    expect(steps.length).toBeLessThan(10);
  });

  it("a persona joga com a heurística quando a busca não termina no prazo", async () => {
    const endless: PersonaPlayer = {
      name: "endless",
      choose: () => {
        throw new Error("unused");
      },
      open: () => ({
        *search() {
          for (;;) yield undefined;
        },
      }),
    };
    let time = 0;
    const search = new SearchQueue({
      now: () => (time += PERSONA_SEARCH_DEADLINE_MS / 10),
    });
    const logged: string[] = [];
    const logger: OnlineLogger = {
      info: (event) => logged.push(event),
      warn: () => {},
      error: () => {},
    };
    const { manager, play, advance } = harness(
      new MemoryOnlineStore({ personaNicks: TEST_NICKS, now: () => NOON }),
      undefined,
      {
        personaPlayer: endless,
        personaSearch: search,
        logger,
      },
    );
    const rooms = manager.runtime.roomsByCode;
    const set = rooms.set.bind(rooms);
    rooms.set = (code, room) => set(code, Object.assign(room, { seed: PERSONA_STARTS_SEED }));
    const room = await play();
    await advance(500);
    expect(room.session!.reconstructIntents().some((intent) => intent.seat === "p2")).toBe(true);
    expect(logged).toContain("persona_search_deadline");
  });
});

describe("#1356 log do deck usado", () => {
  it("depois de uma troca, registra o deck atual", async () => {
    const store = new MemoryOnlineStore({ personaNicks: TEST_NICKS, now: () => NOON });
    const newLegend = await seedLosingStreak(store);
    const logs: Record<string, unknown>[] = [];
    const logger: OnlineLogger = {
      info: (event, fields) => logs.push({ event, ...fields }),
      warn: () => {},
      error: () => {},
    };
    await harness(store, undefined, { logger }).play();
    const deckIds = logs
      .filter((entry) =>
        ["persona_match_started", "persona_seat_assigned"].includes(entry.event as string),
      )
      .map((entry) => entry.deckId as string);
    expect(deckIds).toHaveLength(2);
    for (const deckId of deckIds) {
      expect(deckId).not.toBe(START_DECK.id);
      expect(findTournamentDeck(deckId)!.legend).toBe(newLegend);
    }
  });
});
