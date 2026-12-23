/**
 * #1356: com uma partida com pessoa em andamento, as mesas persona x persona
 * pausam e nenhuma abre; retomam do mesmo ponto quando a última acaba.
 */
import { describe, expect, it } from "vitest";
import { MemoryOnlineStore, type ClientMessage, type ServerMessage } from "@/lib/sim/online";
import {
  DEFAULT_PERSONA_SETTINGS,
  heuristicPersonaPlayer,
  type PersonaSettings,
} from "@/server/online/personas";
import { QueueService } from "@/server/online/queue-service";
import { TEST_NICKS } from "./persona-test-nicks";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";
import type { ActiveRoom, PersonaActionSample } from "@/server/online/room-types";

const V = 1 as const;
const NOON = Date.UTC(2026, 11, 22, 12, 0, 0);

class Person implements RoomConnection {
  readonly accountId: string;
  readonly messages: ServerMessage[] = [];
  constructor(readonly id: string) {
    this.accountId = `account-${id}`;
  }
  send(message: ServerMessage): void {
    this.messages.push(message);
  }
  close(): void {}
}

interface Scheduled {
  readonly at: number;
  readonly order: number;
  readonly callback: () => void;
  cancelled: boolean;
}

function server(
  options: {
    readonly store?: MemoryOnlineStore;
    readonly clock?: { now: number };
    readonly persona?: Partial<PersonaSettings>;
    readonly onPersonaAction?: (sample: PersonaActionSample) => void;
  } = {},
) {
  const clock = options.clock ?? { now: NOON };
  const store =
    options.store ?? new MemoryOnlineStore({ personaNicks: TEST_NICKS, now: () => clock.now });
  let order = 0;
  const schedules: Scheduled[] = [];
  const schedule = (callback: () => void, ms: number) => {
    const item = { at: clock.now + Math.max(0, ms), order: ++order, callback, cancelled: false };
    schedules.push(item);
    return {
      cancel() {
        item.cancelled = true;
      },
    };
  };
  const manager = new RoomManager({
    store,
    now: () => clock.now,
    schedule,
    onError: (error) => {
      throw error;
    },
    sweepIntervalMs: 0,
    // Curta: depois dela a mesa volta a jogar no relógio falso.
    disconnectGraceMs: 200,
    persona: {
      ...DEFAULT_PERSONA_SETTINGS,
      enabled: true,
      tables: 1,
      // Pessoas nas filas pareiam entre si: a persona só entra muito depois.
      waitMinMs: 50_000_000,
      waitMaxMs: 50_000_000,
      turnTimeScale: 0.001,
      rematchRefuseRate: 0,
      ...options.persona,
    },
    personaPlayer: heuristicPersonaPlayer,
    ...(options.onPersonaAction === undefined ? {} : { onPersonaAction: options.onPersonaAction }),
  });
  const queue = new QueueService(manager.runtime, {
    now: () => clock.now,
    schedule,
    ticketTtlMs: 100_000_000,
    personaRandom: () => 0.5,
  });

  async function advance(ms: number): Promise<void> {
    const target = clock.now + ms;
    for (;;) {
      const next = schedules
        .filter((item) => !item.cancelled && item.at <= target)
        .sort((a, b) => a.at - b.at || a.order - b.order)[0];
      if (next === undefined) break;
      next.cancelled = true;
      clock.now = Math.max(clock.now, next.at);
      next.callback();
      await manager.drain();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      await manager.drain();
    }
    clock.now = target;
    await manager.drain();
  }

  const send = async (who: RoomConnection, message: ClientMessage): Promise<void> => {
    await manager.handleMessage(who, message);
    await manager.drain();
  };
  const join = (who: Person): Promise<void> =>
    send(who, {
      type: "queue",
      v: V,
      action: "join",
      name: who.id,
      deck: { kind: "starter", id: "annie" },
      mode: "casual",
    });
  const rooms = (): ActiveRoom[] => [...manager.runtime.roomsByCode.values()];
  const tables = (): ActiveRoom[] =>
    rooms().filter(
      (room) =>
        room.status === "playing" &&
        room.seats.p1?.personaId !== undefined &&
        room.seats.p2?.personaId !== undefined,
    );
  const roomOf = (who: RoomConnection): ActiveRoom => manager.runtime.bindingOf(who)!.room;
  const concede = async (who: Person): Promise<void> => {
    const binding = manager.runtime.bindingOf(who)!;
    await send(who, {
      type: "intent",
      v: V,
      intentId: `concede-${who.id}`,
      expectedSeq: binding.room.session!.seq,
      intent: { type: "concede", seat: binding.seat },
    });
  };
  /** Uma partida entre duas pessoas pela fila. */
  const match = async (a: string, b: string): Promise<[Person, Person]> => {
    const first = new Person(a);
    const second = new Person(b);
    await join(first);
    await join(second);
    return [first, second];
  };
  /** Uma mesa de personas já com algumas jogadas. */
  const runningTable = async (): Promise<ActiveRoom> => {
    await advance(0);
    await advance(50);
    const table = tables()[0]!;
    expect(table.session!.seq).toBeGreaterThan(0);
    return table;
  };

  return {
    clock,
    store,
    manager,
    queue,
    advance,
    send,
    join,
    rooms,
    tables,
    roomOf,
    concede,
    match,
    runningTable,
  };
}

const log = (room: ActiveRoom) => room.session!.reconstructIntents();

describe("#1356 pausa das mesas de personas", () => {
  it("pausa quando uma partida com pessoa começa e retoma sem perder jogada", async () => {
    const s = server();
    const table = await s.runningTable();
    const [alice] = await s.match("alice", "bob");
    const paused = log(table);
    const matchId = table.session!.matchId;

    await s.advance(5_000);
    expect(log(table)).toEqual(paused);
    expect(table.status).toBe("playing");

    await s.concede(alice);
    await s.advance(50);
    expect(table.session!.matchId).toBe(matchId);
    expect(log(table).length).toBeGreaterThan(paused.length);
    expect(log(table).slice(0, paused.length)).toEqual(paused);
    s.queue.close();
  });

  it("não abre mesa nova durante a partida e abre quando ela acaba", async () => {
    const s = server();
    const [alice] = await s.match("alice", "bob");
    await s.advance(100_000);
    expect(s.tables()).toHaveLength(0);
    await s.concede(alice);
    await s.advance(0);
    expect(s.tables()).toHaveLength(1);
    s.queue.close();
  });

  it("com duas partidas, só retoma quando a última acaba", async () => {
    const s = server();
    const table = await s.runningTable();
    const [alice] = await s.match("alice", "bob");
    const [carol] = await s.match("carol", "dan");
    const paused = log(table);
    await s.concede(alice);
    await s.advance(1_000);
    expect(log(table)).toEqual(paused);
    await s.concede(carol);
    await s.advance(50);
    expect(log(table).length).toBeGreaterThan(paused.length);
    s.queue.close();
  });

  it("a persona que enfrenta a pessoa segue jogando e a desistência por desconexão libera", async () => {
    const s = server({ persona: { waitMinMs: 0, waitMaxMs: 0 } });
    const table = await s.runningTable();
    const alice = new Person("alice");
    await s.join(alice);
    await s.advance(0);
    const room = s.roomOf(alice);
    expect(room.seats.p2!.personaId).toBeDefined();
    const paused = log(table);
    // A persona faz o mulligan dela com a mesa pausada.
    await s.advance(50);
    expect(log(room).some((intent) => intent.seat === "p2")).toBe(true);
    expect(log(table)).toEqual(paused);

    await s.manager.handleDisconnect(alice);
    await s.manager.drain();
    await s.advance(100);
    // Dentro da carência a partida ainda conta.
    expect(log(table)).toEqual(paused);
    await s.advance(s.manager.runtime.disconnectGraceMs);
    expect(room.status).toBe("finished");
    expect(log(table).length).toBeGreaterThan(paused.length);
    s.queue.close();
  });

  it("quem sai dos dois lados não segura a pausa", async () => {
    const s = server();
    const table = await s.runningTable();
    const [alice, bob] = await s.match("alice", "bob");
    const paused = log(table);
    await s.manager.handleDisconnect(alice);
    await s.manager.handleDisconnect(bob);
    await s.manager.drain();
    await s.advance(50);
    expect(log(table).length).toBeGreaterThan(paused.length);
    s.queue.close();
  });

  it("sala esperando o amigo não conta como partida", async () => {
    const s = server();
    const table = await s.runningTable();
    const host = new Person("host");
    await s.send(host, {
      type: "hello",
      v: V,
      action: "create",
      name: "Host",
      deck: { kind: "starter", id: "annie" },
    });
    expect(s.roomOf(host).status).toBe("lobby");
    const before = log(table).length;
    await s.advance(50);
    expect(log(table).length).toBeGreaterThan(before);
    s.queue.close();
  });

  it("depois de um restart, as mesas voltam e pausam quando a pessoa retoma a partida", async () => {
    const first = server();
    const table = await first.runningTable();
    const [alice] = await first.match("alice", "bob");
    const matched = alice.messages.find(
      (message) => message.type === "queue" && message.state === "matched",
    );
    if (matched?.type !== "queue") throw new Error("not matched");
    const paused = log(table);
    const code = table.record.code;
    first.queue.close();

    const second = server({ store: first.store, clock: first.clock });
    const back = new Person("alice");
    await second.send(back, {
      type: "hello",
      v: V,
      action: "resume",
      roomCode: matched.roomCode!,
      token: matched.token!,
    });
    // Dentro da carência de quem ainda não voltou.
    await second.advance(100);
    const restored = second.manager.runtime.roomsByCode.get(code)!;
    expect(restored.status).toBe("playing");
    expect(log(restored)).toEqual(paused);
    await second.concede(back);
    await second.advance(50);
    expect(log(restored).length).toBeGreaterThan(paused.length);
    second.queue.close();
  });

  it("a mesa pausada não tem prazo de ação nem é apagada pela limpeza", async () => {
    const s = server();
    const table = await s.runningTable();
    await s.match("alice", "bob");
    const paused = log(table);
    expect(s.manager.runtime.clocks(table).actionDeadlineAt).toEqual({});

    s.clock.now = table.record.expiresAt + 1;
    await s.manager.runtime.sweepExpired();
    expect(s.manager.runtime.roomsByCode.get(table.record.code)).toBe(table);
    expect(await s.store.findRoomByCode(table.record.code)).not.toBeNull();
    expect(table.status).toBe("playing");
    expect(log(table)).toEqual(paused);
    s.queue.close();
  });

  it("com a chave desligada as mesas continuam", async () => {
    const s = server({ persona: { pauseTables: false } });
    const table = await s.runningTable();
    await s.match("alice", "bob");
    const before = log(table).length;
    await s.advance(50);
    expect(log(table).length).toBeGreaterThan(before);
    s.queue.close();
  });
});

describe("#1453 ONLINE_PERSONA_TABLE_TIME_SCALE", () => {
  /** Atraso das jogadas de persona numa mesa e numa partida contra uma pessoa. */
  async function delays(tableTimeScale: number) {
    const samples: PersonaActionSample[] = [];
    const s = server({
      persona: {
        pauseTables: false,
        waitMinMs: 0,
        waitMaxMs: 0,
        turnTimeScale: 0.01,
        tableTimeScale,
      },
      onPersonaAction: (sample) => samples.push(sample),
    });
    await s.advance(0);
    const table = s.tables()[0]!.record.code;
    const alice = new Person("alice");
    await s.join(alice);
    await s.advance(10);
    const room = s.roomOf(alice);
    const seat = s.manager.runtime.bindingOf(alice)!.seat;
    const played = (code: string) => samples.some((sample) => sample.roomCode === code);
    // Passos curtos: a pessoa só responde o que a partida exige, até as duas salas terem jogadas.
    for (let step = 0; step < 200 && !(played(table) && played(room.record.code)); step += 1) {
      await s.advance(200);
      const legal = room.session!.legalFor(seat).find((intent) => intent.type !== "concede");
      if (legal === undefined) continue;
      await s.send(alice, {
        type: "intent",
        v: V,
        intentId: `alice-${step}`,
        expectedSeq: room.session!.seq,
        intent: legal,
      });
    }
    s.queue.close();
    const of = (code: string) =>
      samples.filter((sample) => sample.roomCode === code).map((sample) => sample.delayMs);
    return { table: of(table), person: of(room.record.code) };
  }

  it("multiplica o tempo só na mesa persona x persona", async () => {
    // turnTimeScale 0,01 deixa as duas partidas em dezenas de ms por jogada.
    const base = await delays(1);
    const slow = await delays(100);
    expect(base.table.length).toBeGreaterThan(0);
    expect(base.person.length).toBeGreaterThan(0);
    expect(slow.table.length).toBeGreaterThan(0);
    expect(slow.person.length).toBeGreaterThan(0);
    expect(Math.max(...base.table, ...base.person, ...slow.person)).toBeLessThan(150);
    // 0,01 × 100 volta aos tempos de catálogo, de centenas de ms para cima.
    expect(Math.min(...slow.table)).toBeGreaterThan(200);
  }, 60_000);
});
