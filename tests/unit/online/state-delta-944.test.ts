import { describe, expect, it } from "vitest";
import { starterMatchSetup } from "@/lib/sim/cards";
import type { CardDefinitionMap, IntentInput, Seat } from "@/lib/sim/engine";
import {
  MatchSession,
  MAX_SERVER_MESSAGE_BYTES,
  MemoryOnlineStore,
  PROTOCOL_VERSION,
  type ClientMessage,
  type ServerMessage,
} from "@/lib/sim/online";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";

const V = PROTOCOL_VERSION;

class TestConnection implements RoomConnection {
  readonly accountId: string;
  readonly id: string;
  readonly messages: ServerMessage[] = [];

  constructor(id: string, accountId = `test-${id}`) {
    this.id = id;
    this.accountId = accountId;
  }

  send(message: ServerMessage): void {
    this.messages.push(message);
  }

  close(): void {}
}

function hello(
  action: "create" | "join" | "spectate",
  extra: Partial<Omit<Extract<ClientMessage, { type: "hello" }>, "type" | "v" | "action">> = {},
): Extract<ClientMessage, { type: "hello" }> {
  return { type: "hello", v: V, action, ...extra };
}

function chooseIntent(legal: readonly IntentInput[]): IntentInput | null {
  const usable = legal.filter((intent) => intent.type !== "concede");
  if (usable.length === 0) return null;
  const byType = (type: string) => usable.find((intent) => intent.type === type);
  for (const type of ["decide", "chooseBattlefield", "chooseTurnOrder", "startGame"]) {
    const intent = byType(type);
    if (intent !== undefined) return intent;
  }
  const keep = usable.find((intent) => intent.type === "mulligan" && intent.cardIds?.length === 0);
  if (keep !== undefined) return keep;
  const mulligan = byType("mulligan");
  if (mulligan !== undefined) return mulligan;
  for (const type of [
    "playCard",
    "activateAbility",
    "standardMove",
    "hide",
    "activateRune",
    "passPriority",
    "passFocus",
    "endTurn",
  ]) {
    const intent = byType(type);
    if (intent !== undefined) return intent;
  }
  return usable[0] ?? null;
}

function pickApplyIntent(
  session: MatchSession,
): { readonly seat: Seat; readonly intent: IntentInput } | null {
  for (const seat of ["p1", "p2"] as const) {
    const intent = chooseIntent(session.legalFor(seat));
    if (intent !== null) return { seat, intent };
  }
  return null;
}

function latestState(connection: TestConnection) {
  for (let index = connection.messages.length - 1; index >= 0; index -= 1) {
    const message = connection.messages[index]!;
    if (message.type === "welcome" && message.snapshot !== undefined) {
      return {
        seq: message.snapshot.seq,
        view: message.snapshot.view,
        legal: message.snapshot.legal,
      };
    }
    if (message.type === "matchStart") {
      return {
        seq: message.snapshot.seq,
        view: message.snapshot.view,
        legal: message.snapshot.legal,
      };
    }
    if (message.type === "state") {
      return { seq: message.seq, view: message.view, legal: message.legal };
    }
  }
  return null;
}

function avg(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
}

function cpuMs(): number {
  const usage = process.cpuUsage();
  return (usage.user + usage.system) / 1000;
}

describe("online incremental state frames (#944)", () => {
  it("matches full snapshots without re-redacting the whole log per action", () => {
    const setup = starterMatchSetup(777);
    const session = MatchSession.fromConfig(setup.config, setup.defs, undefined, {
      rules: setup.rules,
    });
    let known: Record<Seat, CardDefinitionMap> = {
      p1: session.snapshotFor("p1").defs,
      p2: session.snapshotFor("p2").defs,
    };
    let applied = 0;
    for (let step = 0; step < 24; step += 1) {
      if (session.state.status.kind === "finished") break;
      const pick = pickApplyIntent(session);
      if (pick === null) break;
      const result = session.apply(pick.seat, {
        intentId: `delta-${step}`,
        expectedSeq: session.state.seq,
        intent: pick.intent,
      });
      expect(result.ok).toBe(true);
      if (!result.ok) break;
      applied += 1;
      for (const seat of ["p1", "p2"] as const) {
        const previous = known[seat];
        const delta = session.incrementalStateFor(seat, previous);
        const snapshot = session.snapshotFor(seat);
        expect(delta.matchId).toBe(session.matchId);
        expect(delta.seq).toBe(snapshot.seq);
        expect(delta.view).toEqual(snapshot.view);
        expect(delta.legal).toEqual(snapshot.legal);
        expect(delta.entry).toEqual(snapshot.log.at(-1));
        expect(delta.defs).toEqual(snapshot.defs);
        const expectedAdded = Object.fromEntries(
          Object.entries(snapshot.defs).filter(([defId]) => previous[defId] === undefined),
        );
        expect(delta.defsAdded).toEqual(expectedAdded);
        known = { ...known, [seat]: delta.defs };
      }
    }
    expect(applied).toBeGreaterThan(10);
  });

  it("keeps the state frame CPU and size flat across a long match with a spectator", async () => {
    const manager = new RoomManager({
      store: new MemoryOnlineStore({ now: () => 1_000 }),
      now: () => 1_000,
      onError: () => {},
      sweepIntervalMs: 0,
    });
    const p1 = new TestConnection("p1");
    const p2 = new TestConnection("p2");
    await manager.handleMessage(p1, hello("create", { name: "Alice", seed: 777 }));
    const welcome = p1.messages.find((message) => message.type === "welcome");
    if (welcome?.type !== "welcome") throw new Error("missing p1 welcome");
    const code = welcome.roomCode;
    await manager.handleMessage(p2, hello("join", { roomCode: code, name: "Bob" }));
    await manager.handleMessage(p1, { type: "ready", v: V, ready: true });
    await manager.handleMessage(p2, { type: "ready", v: V, ready: true });
    const spectator = new TestConnection("spectator");
    await manager.handleMessage(spectator, hello("spectate", { roomCode: code }));

    const times: number[] = [];
    const sizes: number[] = [];
    for (let step = 0; step < 200; step += 1) {
      const p1State = latestState(p1);
      const p2State = latestState(p2);
      if (p1State === null || p2State === null) throw new Error("missing state frames");
      if (p1State.view.status.kind === "finished") break;
      let pick: { readonly connection: TestConnection; readonly state: typeof p1State } | null =
        null;
      for (const [connection, state] of [
        [p1, p1State],
        [p2, p2State],
      ] as const) {
        if (chooseIntent(state.legal) !== null) {
          pick = { connection, state };
          break;
        }
      }
      if (pick === null) break;
      const intent = chooseIntent(pick.state.legal);
      if (intent === null) break;
      const counts = [p1, p2, spectator].map(
        (connection) => connection.messages.filter((message) => message.type === "state").length,
      );
      const started = cpuMs();
      await manager.handleMessage(pick.connection, {
        type: "intent",
        v: V,
        intentId: `perf-${step}`,
        expectedSeq: pick.state.seq,
        intent,
      });
      times.push(cpuMs() - started);
      const frames = [p1, p2, spectator].map(
        (connection, index) =>
          connection.messages.filter((message) => message.type === "state")[counts[index]!],
      );
      const stateFrames = frames.filter(
        (message): message is Extract<ServerMessage, { type: "state" }> =>
          message?.type === "state",
      );
      expect(stateFrames).toHaveLength(3);
      for (const frame of stateFrames) expect(frame).not.toHaveProperty("log");
      sizes.push(Math.max(...stateFrames.map((frame) => JSON.stringify(frame).length)));
    }

    expect(times.length).toBeGreaterThanOrEqual(150);
    const n = times.length;
    const quarter = Math.floor(n / 4);
    const firstCpu = avg(times.slice(0, quarter));
    const lastCpu = avg(times.slice(3 * quarter));
    const firstSize = avg(sizes.slice(0, quarter));
    const lastSize = avg(sizes.slice(3 * quarter, n));
    expect(lastCpu).toBeLessThan(firstCpu * 2);
    expect(lastSize).toBeLessThan(firstSize * 1.5);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(MAX_SERVER_MESSAGE_BYTES);
  }, 30_000);
});
