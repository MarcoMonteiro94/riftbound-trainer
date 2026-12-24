/**
 * #1477: falha de gravação (`storage_error`) não é recusa do motor. A persona
 * repete a mesma jogada com espera crescente até o banco voltar, sem gastar a
 * tentativa nem a jogada segura; recusa do motor continua com duas tentativas e
 * a jogada segura; a espera some quando a sala fecha ou o servidor para.
 */
import { describe, expect, it, vi } from "vitest";
import type { Intent } from "@/lib/sim/engine";
import { MemoryOnlineStore, type MatchProgress, type ServerMessage } from "@/lib/sim/online";
import {
  buildPersonaInput,
  choosePersonaIntent,
  findPersona,
  heuristicPersonaPlayer,
  personaActionableCount,
  type Persona,
} from "@/server/online/personas";
import { TEST_NICKS } from "./persona-test-nicks";
import { harness, NOON, PERSONA, V } from "./personas-server-support";

class FlakyStore extends MemoryOnlineStore {
  failures = 0;
  onFail: (() => void) | null = null;
  failNext(count: number): void {
    this.failures = count;
  }

  override async appendIntent(
    matchId: string,
    expectedSeq: number,
    intent: Intent,
    progress: MatchProgress & { readonly seq: number },
  ): Promise<boolean> {
    if (this.failures > 0) {
      this.failures -= 1;
      this.onFail?.();
      return false;
    }
    return super.appendIntent(matchId, expectedSeq, intent, progress);
  }
}

const active = (id: string): Persona => ({
  ...findPersona(id)!,
  activeHours: { startHour: 0, endHour: 24 },
});

function personaTable(h: ReturnType<typeof harness>) {
  const room = [...h.manager.runtime.roomsByCode.values()].find(
    (candidate) =>
      candidate.status === "playing" &&
      candidate.seats.p1?.personaId !== undefined &&
      candidate.seats.p2?.personaId !== undefined,
  );
  if (room === undefined) throw new Error("no persona table opened");
  return room;
}

function nextRetry(h: ReturnType<typeof harness>) {
  return h.schedules
    .filter((item) => !item.cancelled && item.at >= h.now() && item.at - h.now() <= 30_000)
    .sort((a, b) => a.at - b.at)[0];
}

async function playHumanToEnd(
  h: ReturnType<typeof harness>,
  room: ReturnType<typeof personaTable>,
): Promise<void> {
  let guard = 0;
  while (room.status === "playing" && guard < 5_000) {
    guard += 1;
    const session = room.session;
    if (session === null) break;
    const legal = session.legalFor("p1");
    if (personaActionableCount(legal) > 0) {
      const input = buildPersonaInput(session.state, "p1", session.defs, PERSONA, {
        matchId: session.matchId,
        legal,
      });
      const intent = choosePersonaIntent(input, PERSONA, session.matchId, heuristicPersonaPlayer);
      await h.manager.handleMessage(h.connection, {
        type: "intent",
        v: V,
        intentId: `human:${session.matchId}:${session.seq}`,
        expectedSeq: session.seq,
        intent,
      });
    }
    await h.advance(50);
  }
}

function noRejectionLogs(h: ReturnType<typeof harness>): void {
  expect(h.logs.filter((entry) => entry.event === "persona_intent_rejected")).toEqual([]);
  expect(h.logs.filter((entry) => entry.event === "persona_safe_move")).toEqual([]);
  expect(h.logs.filter((entry) => entry.event === "persona_safe_move_rejected")).toEqual([]);
}

describe("#1477 gravação das personas", () => {
  it("recovers from more than two storage failures and finishes a persona table", async () => {
    const store = new FlakyStore({ personaNicks: TEST_NICKS, now: () => NOON });
    const h = harness(store, undefined, {
      tables: 1,
      personaCatalog: [PERSONA, active("flickerfox")],
    });
    await h.advance(0);
    const room = personaTable(h);
    store.failNext(4);

    await h.advance(10);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const retry = nextRetry(h);
      expect(retry).toBeTruthy();
      await h.advance(Math.max(0, retry!.at - h.now()));
    }
    expect(room.session!.seq).toBeGreaterThan(0);
    expect(store.failures).toBe(0);
    expect(h.manager.runtime.roomsByCode.get(room.record.code)).toBe(room);
    const retryLogs = h.logs.filter((entry) => entry.event === "persona_storage_retry");
    const recoveredLogs = h.logs.filter((entry) => entry.event === "persona_storage_recovered");
    expect(retryLogs.length).toBeGreaterThanOrEqual(1);
    expect(retryLogs.length).toBeLessThanOrEqual(2);
    expect(recoveredLogs.length).toBeGreaterThanOrEqual(1);
    expect(recoveredLogs.length).toBeLessThanOrEqual(retryLogs.length);
    noRejectionLogs(h);

    let waited = 0;
    while (room.status === "playing" && waited < 120_000) {
      await h.advance(1_000);
      waited += 1_000;
    }
    expect(room.status).toBe("finished");
    expect(room.session!.state.status.kind).toBe("finished");
    const history = await store.listMatchHistory();
    expect(history.some((row) => row.matchId === room.session!.matchId)).toBe(true);
  }, 60_000);

  it("recovers against a person and the match still reaches the end", async () => {
    const store = new FlakyStore({ personaNicks: TEST_NICKS, now: () => NOON });
    const h = harness(store);
    const room = await h.play();
    expect(room.seats.p2?.personaId).toBe(PERSONA.id);
    store.failNext(4);

    await h.advance(20_000);
    expect(room.session!.seq).toBeGreaterThan(0);
    expect(store.failures).toBe(0);
    expect(h.logs.filter((entry) => entry.event === "persona_storage_retry")).toHaveLength(1);
    expect(h.logs.filter((entry) => entry.event === "persona_storage_recovered")).toHaveLength(1);
    noRejectionLogs(h);

    await playHumanToEnd(h, room);
    expect(room.status).toBe("finished");
    expect(room.session!.state.status.kind).toBe("finished");
    const wire: ServerMessage[] = h.connection.messages;
    expect(JSON.stringify(wire)).not.toContain("personaId");
  }, 30_000);

  it("grows the wait 1 s, 2 s, 4 s up to 30 s and logs only the first failure and recovery", async () => {
    const store = new FlakyStore({ personaNicks: TEST_NICKS, now: () => NOON });
    const h = harness(store);
    const room = await h.play();
    const failTimes: number[] = [];
    store.onFail = () => failTimes.push(h.now());
    store.failNext(7);

    const retryAts: number[] = [];
    const failureCounts: number[] = [];
    await h.advance(10);
    const first = nextRetry(h);
    expect(first).toBeTruthy();
    retryAts.push(first!.at);
    failureCounts.push(failTimes.length);
    for (let index = 0; index < 6; index += 1) {
      await h.advance(Math.max(0, retryAts.at(-1)! - h.now()));
      const retry = nextRetry(h);
      expect(retry).toBeTruthy();
      retryAts.push(retry!.at);
      failureCounts.push(failTimes.length);
    }
    expect(failureCounts).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(retryAts[0]! - failTimes[0]!).toBe(1_000);
    expect(retryAts[1]! - retryAts[0]!).toBe(2_000);
    expect(retryAts[2]! - retryAts[1]!).toBe(4_000);
    expect(retryAts[3]! - retryAts[2]!).toBe(8_000);
    expect(retryAts[4]! - retryAts[3]!).toBe(16_000);
    expect(retryAts[5]! - retryAts[4]!).toBe(30_000);
    expect(retryAts[6]! - retryAts[5]!).toBe(30_000);

    await h.advance(Math.max(0, retryAts[6]! - h.now()));
    expect(room.session!.seq).toBeGreaterThan(0);
    expect(store.failures).toBe(0);
    expect(h.logs.filter((entry) => entry.event === "persona_storage_retry")).toHaveLength(1);
    expect(h.logs.filter((entry) => entry.event === "persona_storage_recovered")).toHaveLength(1);
    noRejectionLogs(h);
  }, 20_000);

  it("retries the safe move too when its storage fails", async () => {
    const store = new FlakyStore({ personaNicks: TEST_NICKS, now: () => NOON });
    const h = harness(store, undefined, { onError: () => {} });
    const room = await h.play();
    const session = room.session!;
    const original = session.apply.bind(session);
    let engineRejections = 2;
    const spy = vi.spyOn(session, "apply").mockImplementation((seat, envelope) => {
      if (engineRejections > 0) {
        engineRejections -= 1;
        return { ok: false, code: "invalid_intent", message: "Invalid intent", seq: session.seq };
      }
      return original(seat, envelope);
    });
    store.failNext(2);

    await h.advance(20_000);
    expect(room.session!.seq).toBe(1);
    expect(store.failures).toBe(0);
    expect(h.logs.filter((entry) => entry.event === "persona_intent_rejected")).toHaveLength(2);
    expect(h.logs.filter((entry) => entry.event === "persona_safe_move")).toHaveLength(1);
    expect(h.logs.filter((entry) => entry.event === "persona_safe_move_rejected")).toEqual([]);
    expect(h.logs.filter((entry) => entry.event === "persona_storage_retry")).toHaveLength(1);
    expect(h.logs.filter((entry) => entry.event === "persona_storage_recovered")).toHaveLength(1);
    spy.mockRestore();
  }, 10_000);

  it("drops the wait when the room closes or the server stops", async () => {
    const closedStore = new FlakyStore({ personaNicks: TEST_NICKS, now: () => NOON });
    const closed = harness(closedStore);
    const closedRoom = await closed.play();
    closedStore.failNext(1);
    await closed.advance(10);
    const closedRetry = nextRetry(closed);
    expect(closedRetry).toBeTruthy();
    closed.manager.runtime.notifyRoomDiscarded(closedRoom);
    expect(closedRetry!.cancelled).toBe(true);

    const stoppedStore = new FlakyStore({ personaNicks: TEST_NICKS, now: () => NOON });
    const stopped = harness(stoppedStore);
    await stopped.play();
    stoppedStore.failNext(1);
    await stopped.advance(10);
    const stoppedRetry = nextRetry(stopped);
    expect(stoppedRetry).toBeTruthy();
    stopped.manager.runtime.notifyServerStopped();
    expect(stoppedRetry!.cancelled).toBe(true);
  }, 10_000);
});
