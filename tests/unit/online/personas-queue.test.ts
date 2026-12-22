import { describe, expect, it } from "vitest";
import {
  MemoryOnlineStore,
  type ClientMessage,
  type DeckChoice,
  type ServerMessage,
} from "@/lib/sim/online";
import { PERSONAS, type Persona } from "@/server/online/personas";
import { QueueService } from "@/server/online/queue-service";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";

const V = 1 as const;

class TestConnection implements RoomConnection {
  readonly id: string;
  readonly accountId?: string;
  readonly messages: ServerMessage[] = [];

  constructor(id: string, accountId: string | undefined = `test-${id}`) {
    this.id = id;
    if (accountId !== undefined) this.accountId = accountId;
  }

  send(message: ServerMessage): void {
    this.messages.push(message);
  }

  close(): void {}
}

interface Scheduled {
  readonly at: number;
  readonly order: number;
  readonly ms: number;
  readonly callback: () => void;
  cancelled: boolean;
}

interface FurnitureOptions {
  readonly enabled?: boolean;
  readonly maxConcurrentMatches?: number;
  readonly ticketTtlMs?: number;
  readonly random?: () => number;
  readonly catalog?: readonly Persona[];
  readonly turnTimeScale?: number;
}

interface Furniture {
  readonly clock: {
    now(): number;
    advance(ms: number): void;
    set(at: number): void;
  };
  readonly schedules: Scheduled[];
  readonly store: MemoryOnlineStore;
  readonly manager: RoomManager;
  readonly queue: QueueService;
}

function furniture(options: FurnitureOptions = {}): Furniture {
  let current = 1_000;
  let order = 0;
  const clock = {
    now: () => current,
    advance(ms: number) {
      current += ms;
    },
    set(at: number) {
      current = at;
    },
  };
  const schedules: Scheduled[] = [];
  const schedule = (callback: () => void, ms: number) => {
    const item: Scheduled = {
      at: current + Math.max(0, ms),
      order: ++order,
      ms,
      callback,
      cancelled: false,
    };
    schedules.push(item);
    return {
      cancel() {
        item.cancelled = true;
      },
    };
  };
  const store = new MemoryOnlineStore({ now: clock.now });
  const manager = new RoomManager({
    store,
    now: clock.now,
    schedule,
    onError: () => {},
    sweepIntervalMs: 0,
    persona: {
      enabled: options.enabled ?? true,
      maxConcurrentMatches: options.maxConcurrentMatches ?? 3,
      waitMinMs: 20_000,
      waitMaxMs: 30_000,
      turnTimeScale: options.turnTimeScale ?? 1,
      rematchRefuseRate: 0,
    },
  });
  const queue = new QueueService(manager.runtime, {
    now: clock.now,
    ticketTtlMs: options.ticketTtlMs ?? 60_000,
    schedule,
    personaRandom: options.random ?? (() => 0.5),
    ...(options.catalog === undefined ? {} : { personaCatalog: options.catalog }),
  });
  return { clock, schedules, store, manager, queue };
}

async function advance(fixture: Furniture, ms: number): Promise<void> {
  const { clock, schedules, manager } = fixture;
  const target = clock.now() + ms;
  for (;;) {
    const next = schedules
      .filter((item) => !item.cancelled && item.at <= target)
      .sort((a, b) => a.at - b.at || a.order - b.order)[0];
    if (next === undefined) break;
    next.cancelled = true;
    clock.set(next.at);
    next.callback();
    await manager.drain();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await manager.drain();
  }
  clock.set(target);
  await manager.drain();
}

function queueMessage(
  action: "join" | "cancel",
  extra: Partial<Omit<Extract<ClientMessage, { type: "queue" }>, "type" | "v" | "action">> = {},
): Extract<ClientMessage, { type: "queue" }> {
  return { type: "queue", v: V, action, ...extra };
}

const ANNIE: DeckChoice = { kind: "starter", id: "annie" };

function queueMessages(connection: TestConnection) {
  return connection.messages.filter(
    (message): message is Extract<ServerMessage, { type: "queue" }> => message.type === "queue",
  );
}

describe("#1315 persona Casual queue", () => {
  it("waits the drawn 20-30 s before a persona enters the Casual ticket", async () => {
    const f = furniture({ random: () => 0.5 });
    const alice = new TestConnection("alice");
    await f.manager.handleMessage(alice, queueMessage("join", { name: "Alice", deck: ANNIE }));
    expect(queueMessages(alice).at(-1)).toMatchObject({ state: "waiting", mode: "casual" });
    expect(f.queue.pendingCount).toBe(1);

    await advance(f, 24_999);
    expect(queueMessages(alice).some((message) => message.state === "matched")).toBe(false);
    expect(f.manager.runtime.roomsByCode.size).toBe(0);

    await advance(f, 1);
    const matched = queueMessages(alice).at(-1);
    expect(matched).toMatchObject({ type: "queue", state: "matched", mode: "casual", seat: "p1" });
    expect(matched?.roomCode).toBeTruthy();
    expect(matched?.token).toBeTruthy();
    expect(f.queue.pendingCount).toBe(0);

    const room = f.manager.runtime.roomsByCode.get(matched!.roomCode!);
    expect(room?.status).toBe("playing");
    const personaId = room?.seats.p2?.personaId;
    expect(personaId).toBeTruthy();
    const persona = PERSONAS.find((candidate) => candidate.id === personaId)!;
    expect(room?.seats.p2?.name).toBe(persona.nick);
    expect(room?.seats.p1?.personaId).toBeUndefined();
    // The shown deck name is the persona's, never the tournament deck's.
    expect(room?.resolvedDecks.p2?.summary.name).toBe(persona.nick);
    expect(room?.resolvedDecks.p2?.summary.name).not.toBe(
      room?.resolvedDecks.p2?.name === persona.nick
        ? "Kennen – Heart of the Tempest"
        : room?.resolvedDecks.p2?.name,
    );
    expect(room?.resolvedDecks.p2?.name).toBe(persona.nick);
    // The persona seat never gets a client token and the marker stays internal.
    const welcomeOrStart = alice.messages.filter(
      (message) => message.type === "matchStart" || message.type === "queue",
    );
    expect(JSON.stringify(welcomeOrStart)).not.toContain("personaId");
    expect(JSON.stringify(f.manager.runtime.roomView(room!))).not.toContain("personaId");
  });

  it("draws the wait inside [20 s, 30 s]", async () => {
    const early = furniture({ random: () => 0 });
    const earlyConn = new TestConnection("early");
    await early.manager.handleMessage(earlyConn, queueMessage("join", { deck: ANNIE }));
    const waitMin = Math.min(
      ...early.schedules
        .filter((item) => !item.cancelled && item.ms !== 60_000)
        .map((item) => item.ms),
    );
    expect(waitMin).toBe(20_000);

    const late = furniture({ random: () => 0.999999 });
    const lateConn = new TestConnection("late");
    await late.manager.handleMessage(lateConn, queueMessage("join", { deck: ANNIE }));
    const waitMax = Math.max(
      ...late.schedules
        .filter((item) => !item.cancelled && item.ms !== 60_000)
        .map((item) => item.ms),
    );
    expect(waitMax).toBe(30_000);
  });

  it("pairs two humans first, even past a queued persona deadline", async () => {
    const f = furniture({ random: () => 0 });
    const alice = new TestConnection("alice");
    const bob = new TestConnection("bob");
    await f.manager.handleMessage(alice, queueMessage("join", { name: "Alice", deck: ANNIE }));
    await advance(f, 15_000);
    await f.manager.handleMessage(bob, queueMessage("join", { name: "Bob", deck: ANNIE }));
    expect(queueMessages(alice).at(-1)).toMatchObject({ state: "matched", seat: "p1" });
    expect(queueMessages(bob).at(-1)).toMatchObject({ state: "matched", seat: "p2" });
    const code = queueMessages(alice).at(-1)!.roomCode!;
    expect(queueMessages(bob).at(-1)!.roomCode).toBe(code);
    const room = f.manager.runtime.roomsByCode.get(code)!;
    expect(room.seats.p1?.personaId).toBeUndefined();
    expect(room.seats.p2?.personaId).toBeUndefined();
    expect(f.manager.runtime.roomsByCode.size).toBe(1);

    await advance(f, 30_000);
    expect(f.manager.runtime.roomsByCode.size).toBe(1);
    expect(queueMessages(alice).filter((message) => message.state === "matched")).toHaveLength(1);
  });

  it("cancelling before the deadline creates no persona room", async () => {
    const f = furniture({ random: () => 0.5 });
    const alice = new TestConnection("alice");
    await f.manager.handleMessage(alice, queueMessage("join", { deck: ANNIE }));
    await advance(f, 10_000);
    await f.manager.handleMessage(alice, queueMessage("cancel"));
    expect(queueMessages(alice).at(-1)).toMatchObject({ state: "cancelled" });
    expect(f.queue.pendingCount).toBe(0);
    await advance(f, 60_000);
    expect(f.manager.runtime.roomsByCode.size).toBe(0);
    expect(queueMessages(alice).some((message) => message.state === "matched")).toBe(false);
  });

  it("never gives a Ranked ticket a persona in part 1", async () => {
    const f = furniture({ random: () => 0 });
    const alice = new TestConnection("alice", "account-ranked");
    await f.manager.handleMessage(
      alice,
      queueMessage("join", { name: "Alice", deck: ANNIE, mode: "ranked" }),
    );
    await advance(f, 40_000);
    expect(f.queue.pendingCount).toBe(1);
    expect(f.manager.runtime.roomsByCode.size).toBe(0);
    expect(queueMessages(alice).some((message) => message.state === "matched")).toBe(false);
  });

  it("stays off by default", async () => {
    const f = furniture({ enabled: false });
    const alice = new TestConnection("alice");
    await f.manager.handleMessage(alice, queueMessage("join", { deck: ANNIE }));
    await advance(f, 35_000);
    expect(f.queue.pendingCount).toBe(1);
    expect(f.manager.runtime.roomsByCode.size).toBe(0);
    expect(queueMessages(alice).some((message) => message.state === "matched")).toBe(false);
  });

  it("keeps the ticket waiting as today when the persona quota is full", async () => {
    const f = furniture({ random: () => 0, maxConcurrentMatches: 1 });
    const alice = new TestConnection("alice");
    const bob = new TestConnection("bob");
    await f.manager.handleMessage(alice, queueMessage("join", { name: "Alice", deck: ANNIE }));
    await advance(f, 20_000);
    expect(queueMessages(alice).at(-1)).toMatchObject({ state: "matched" });
    expect(f.manager.runtime.roomsByCode.size).toBe(1);

    await f.manager.handleMessage(bob, queueMessage("join", { name: "Bob", deck: ANNIE }));
    await advance(f, 20_000);
    expect(queueMessages(bob).some((message) => message.state === "matched")).toBe(false);
    expect(f.queue.pendingCount).toBe(1);
    expect(f.manager.runtime.roomsByCode.size).toBe(1);
  });

  it("never repeats the last persona the player faced", async () => {
    const f = furniture({ random: () => 0 });
    const alice = new TestConnection("alice", "account-repeat");
    await f.manager.handleMessage(alice, queueMessage("join", { name: "Alice", deck: ANNIE }));
    await advance(f, 20_000);
    const firstCode = queueMessages(alice).find(
      (message) => message.state === "matched",
    )!.roomCode!;
    const firstPersona = f.manager.runtime.roomsByCode.get(firstCode)!.seats.p2!.personaId!;

    // The old connection is bound to its room; a new connection of the same
    // account queues again and must get a different persona.
    const again = new TestConnection("alice-2", "account-repeat");
    await f.manager.handleMessage(again, queueMessage("join", { name: "Alice", deck: ANNIE }));
    await advance(f, 20_000);
    const secondCode = queueMessages(again).find(
      (message) => message.state === "matched",
    )!.roomCode!;
    const secondPersona = f.manager.runtime.roomsByCode.get(secondCode)!.seats.p2!.personaId!;
    expect(secondPersona).toBeTruthy();
    expect(secondPersona).not.toBe(firstPersona);
  });
});
