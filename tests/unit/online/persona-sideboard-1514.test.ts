/** A persona troca o sideboard entre os jogos de uma melhor de 3 (#1514). */

import { describe, expect, it } from "vitest";
import { applySideboard, findTournamentDeck, type DeckList } from "@/lib/sim/cards";
import type { Seat } from "@/lib/sim/engine";
import {
  MemoryOnlineStore,
  type DeckChoice,
  type ServerMessage,
  type SeriesView,
} from "@/lib/sim/online";
import type { MatchReplay } from "@/lib/sim/replay/format";
import { PERSONAS, personaDeckList, type Persona } from "@/server/online/personas";
import {
  personaSideboardSwaps,
  SIDEBOARD_PLANS,
  type SideboardPlan,
} from "@/server/online/personas/sideboard";
import { QueueService } from "@/server/online/queue-service";
import { applyIntentEnvelope } from "@/server/online/room-match";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";
import { findPlan } from "../../../tools/sideboard-measure";
import { TEST_NICKS } from "./persona-test-nicks";

const V = 1 as const;
const KENNEN = "kennen-heart-of-the-tempest";
const REKSAI = "reksai-void-burrower";

const deckOf = (id: string) => findTournamentDeck(id)!;
const listOf = (id: string): DeckList => {
  const { legend, champion, mainDeck, runes, battlefields, sideboard } = deckOf(id);
  return { legend, champion, mainDeck, runes, battlefields, sideboard: sideboard! };
};

const PERSONA: Persona = {
  ...PERSONAS.find((persona) => persona.tournamentDeckId === KENNEN)!,
  activeHours: { startHour: 0, endHour: 24 },
};
const PLAN = SIDEBOARD_PLANS.find(
  (plan) => plan.deckId === KENNEN && plan.opponentDeckId === REKSAI,
)!;
const REGISTERED: DeckList = { ...personaDeckList(PERSONA), sideboard: deckOf(KENNEN).sideboard! };
const swapped = (): DeckList => {
  const result = applySideboard(REGISTERED, PLAN.swaps);
  if (!result.ok) throw new Error(result.reason);
  return result.list;
};

const counts = (list: DeckList) =>
  Object.fromEntries(list.mainDeck.map(({ name, count }) => [name, count]));

class TestConnection implements RoomConnection {
  readonly messages: ServerMessage[] = [];
  readonly series = true;
  readonly accountId = "account-person";
  readonly id = "person";

  send(message: ServerMessage): void {
    this.messages.push(structuredClone(message));
  }

  close(): void {}
}

/** Guarda os replays, que o store de memória não guarda. */
class ReplayStore extends MemoryOnlineStore {
  readonly replays = new Map<string, MatchReplay>();

  async recordMatchReplay(matchId: string, replay: MatchReplay): Promise<boolean> {
    this.replays.set(matchId, replay);
    return true;
  }
}

/** Um servidor sobre `store`; `start` é o relógio na subida. */
function server(store: ReplayStore, clock: { now: number }) {
  const tasks: { at: number; callback: () => void; done: boolean }[] = [];
  const logs: { readonly event: string; readonly fields: Record<string, unknown> }[] = [];
  const schedule = (callback: () => void, ms: number) => {
    const task = { at: clock.now + Math.max(0, ms), callback, done: false };
    tasks.push(task);
    return {
      cancel: () => {
        task.done = true;
      },
    };
  };
  const log = (event: string, fields?: Record<string, unknown>) => {
    logs.push({ event, fields: fields ?? {} });
  };
  const manager = new RoomManager({
    store,
    now: () => clock.now,
    schedule,
    onError: (error) => {
      throw error;
    },
    sweepIntervalMs: 0,
    actionTimeoutMs: 10_000_000,
    logger: { info: log, warn: log, error: log },
    persona: {
      enabled: true,
      tables: 0,
      waitMinMs: 1_000,
      waitMaxMs: 1_000,
      maxConcurrentMatches: 3,
      turnTimeScale: 0.001,
      rematchRefuseRate: 0,
    },
  });
  const queue = new QueueService(manager.runtime, {
    now: () => clock.now,
    schedule,
    personaRandom: () => 0.5,
    personaCatalog: [PERSONA],
  });
  const settle = async (): Promise<void> => {
    await manager.drain();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await manager.drain();
  };
  const advance = async (ms: number): Promise<void> => {
    const until = clock.now + ms;
    for (;;) {
      const next = tasks
        .filter((task) => !task.done && task.at <= until)
        .sort((a, b) => a.at - b.at)[0];
      if (next === undefined) break;
      next.done = true;
      clock.now = Math.max(clock.now, next.at);
      next.callback();
      await settle();
    }
    clock.now = until;
    await settle();
  };
  return { manager, queue, advance, settle, logs };
}

/** Longo o bastante para a pausa de gente da persona entre os jogos. */
const PAUSE = 60_000;

async function table(deck: DeckChoice = { kind: "list", list: listOf(REKSAI) }) {
  const clock = { now: 1_000 };
  const store = new ReplayStore({ personaNicks: TEST_NICKS, now: () => clock.now });
  let host = server(store, clock);
  let person = new TestConnection();
  await host.manager.handleMessage(person, {
    type: "queue",
    v: V,
    action: "join",
    name: "Alice",
    deck,
    bestOf: 3,
  });
  await host.advance(1_000);
  const matched = person.messages.findLast((message) => message.type === "queue")!;
  if (matched.type !== "queue" || matched.roomCode === undefined) throw new Error("no match");
  const { roomCode, token } = matched;

  const room = () => host.manager.runtime.roomsByCode.get(roomCode)!;
  const state = () => room().record.series!.state!;
  const match = async () => (await store.getMatch(room().record.currentMatchId!))!;
  const view = (): SeriesView => {
    const message = person.messages.findLast((entry) => entry.type === "series")!;
    if (message.type !== "series") throw new Error("no series");
    return message.series;
  };
  let intents = 0;
  /** `seat` desiste do jogo em andamento. */
  const concede = async (seat: Seat) => {
    intents += 1;
    const intent = {
      intentId: `concede-${intents}`,
      expectedSeq: room().session!.seq,
      intent: { type: "concede", seat } as const,
    };
    if (seat === "p1") {
      await host.manager.handleMessage(person, { type: "intent", v: V, ...intent });
    } else {
      await host.manager.runtime.enqueueRoom(room(), async () => {
        await applyIntentEnvelope(host.manager.runtime, room(), "p2", intent);
      });
    }
    await host.settle();
  };
  const ready = async () => {
    await host.manager.handleMessage(person, {
      type: "seriesReady",
      v: V,
      game: view().game,
      swaps: [],
    });
    await host.settle();
  };
  /** Um servidor novo sobre o mesmo banco, com a pessoa de volta. */
  const restart = async () => {
    clock.now += 1_000;
    host = server(store, clock);
    person = new TestConnection();
    await host.manager.handleMessage(person, {
      type: "hello",
      v: V,
      action: "resume",
      roomCode,
      token: token!,
    });
    await host.settle();
  };

  return {
    store,
    room,
    state,
    match,
    view,
    concede,
    ready,
    restart,
    advance: (ms: number) => host.advance(ms),
    settle: () => host.settle(),
    logs: () => host.logs,
    person: () => person,
    rematch: async () => {
      await host.manager.handleMessage(person, { type: "rematch", v: V });
      await host.advance(PAUSE);
    },
  };
}

describe("#1514 persona sideboarding in a best of 3", () => {
  it("swaps for games 2 and 3, tells the person only the count, and starts over next series", async () => {
    const t = await table();
    expect(t.room().seats.p2?.personaId).toBe(PERSONA.id);
    const matches = [t.room().record.currentMatchId!];
    expect((await t.match()).deckLists!.p2).toEqual(t.state().decks.p2.list);

    await t.concede("p1");
    // A mesma pausa de hoje: nada antes dela.
    expect(t.view().between!.ready.p2).toBe(false);
    await t.advance(PAUSE);
    expect(t.view().between!.ready).toEqual({ p1: false, p2: true });
    const count = REGISTERED.sideboard!.reduce((sum, entry) => sum + entry.count, 0);
    expect(t.view().sideboardCount.p2).toBe(count);
    await t.ready();

    matches.push(t.room().record.currentMatchId!);
    expect(counts((await t.match()).deckLists!.p2)).toEqual(counts(swapped()));
    const own = JSON.stringify(listOf(REKSAI));
    const told = JSON.stringify(t.person().messages);
    const hidden = PLAN.swaps.map((swap) => swap.in).filter((name) => !own.includes(name));
    expect(hidden.length).toBeGreaterThan(0);
    for (const name of hidden) expect(told).not.toContain(name);

    await t.concede("p2");
    await t.advance(PAUSE);
    await t.ready();
    matches.push(t.room().record.currentMatchId!);
    expect(counts((await t.match()).deckLists!.p2)).toEqual(counts(swapped()));
    await t.concede("p1");
    await t.settle();

    const played = matches.map((id) => counts(t.store.replays.get(id)!.deckLists.p2));
    expect(played).toEqual([counts(REGISTERED), counts(swapped()), counts(swapped())]);
    const logged = t.logs().filter((entry) => entry.event === "persona_sideboard");
    expect(logged.map((entry) => entry.fields)).toEqual([
      expect.objectContaining({ personaId: PERSONA.id, game: 2, swaps: PLAN.swaps.length }),
    ]);
    expect(JSON.stringify(logged)).not.toContain(TEST_NICKS[PERSONA.id]);

    await t.rematch();
    expect(t.view()).toMatchObject({ phase: "game", game: 1 });
    expect(counts((await t.match()).deckLists!.p2)).toEqual(counts(REGISTERED));
  });

  it("keeps the swapped list across restarts of the server", async () => {
    const t = await table();
    await t.concede("p1");
    // Reinício antes de a persona confirmar: ela confirma, com a troca, depois.
    await t.restart();
    await t.advance(PAUSE);
    expect(t.view().between!.ready.p2).toBe(true);
    // E outro depois de confirmar.
    await t.restart();
    await t.ready();
    expect(counts((await t.match()).deckLists!.p2)).toEqual(counts(swapped()));
    const hash = t.room().session!.stateHash();
    await t.restart();
    expect(t.room().session!.stateHash()).toBe(hash);
    expect(counts(t.state().lists.p2)).toEqual(counts(swapped()));
  });

  it("does not swap against a Legend outside the tournament decks", async () => {
    const t = await table({ kind: "starter", id: "annie" });
    await t.concede("p1");
    await t.advance(PAUSE);
    await t.ready();
    expect(t.view()).toMatchObject({ phase: "game", game: 2 });
    expect((await t.match()).deckLists!.p2).toEqual(t.state().decks.p2.list);
    expect(t.logs().filter((entry) => entry.event === "persona_sideboard")).toEqual([]);
  });

  it("does not swap after a drawn game", async () => {
    const t = await table();
    await t.concede("p1");
    const series = t.state();
    t.room().record = {
      ...t.room().record,
      series: {
        bestOf: 3,
        state: { ...series, between: { ...series.between!, sideboarding: false } },
      },
    };
    await t.advance(PAUSE);
    expect(t.state().between).toMatchObject({ ready: { p2: true }, submitted: {} });
  });
});

describe("#1514 the plan table", () => {
  const input = {
    registered: REGISTERED,
    current: REGISTERED,
    opponentLegend: deckOf(REKSAI).legend,
  };

  it("holds the measured plans, each legal on its tournament deck", () => {
    expect(SIDEBOARD_PLANS).toHaveLength(11);
    const keys = SIDEBOARD_PLANS.map((plan) => `${plan.deckId}:${plan.opponentDeckId}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const plan of SIDEBOARD_PLANS) {
      expect(plan.swaps).toEqual(findPlan(plan.deckId, plan.plan).swaps);
      const list = listOf(plan.deckId);
      const result = applySideboard(list, plan.swaps);
      expect(result, `${plan.deckId} vs ${plan.opponentDeckId}`).toMatchObject({ ok: true });
      expect(
        personaSideboardSwaps({
          registered: list,
          current: list,
          opponentLegend: deckOf(plan.opponentDeckId).legend,
        }),
      ).toEqual(plan.swaps);
    }
  });

  it("answers no swap whenever something does not match", () => {
    expect(personaSideboardSwaps(input)).toEqual(PLAN.swaps);
    // Lista que não é a do torneio, lista já trocada, confronto desconhecido.
    const changed = { ...REGISTERED, sideboard: REGISTERED.sideboard!.slice(1) };
    expect(personaSideboardSwaps({ ...input, registered: changed, current: changed })).toEqual([]);
    expect(personaSideboardSwaps({ ...input, current: swapped() })).toEqual([]);
    expect(personaSideboardSwaps({ ...input, opponentLegend: "Annie - Dark Child" })).toEqual([]);
    // Plano que o validador do sideboard recusa.
    const invalid: SideboardPlan = { ...PLAN, swaps: [{ out: "Nothing", in: "Gust" }] };
    expect(personaSideboardSwaps(input, [invalid])).toEqual([]);
  });
});
