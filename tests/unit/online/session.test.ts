import { describe, expect, it } from "vitest";
import { starterMatchSetup } from "@/lib/sim/cards";
import {
  HIDDEN_DEF_ID,
  hashState,
  hashValue,
  legalIntents,
  projectSpectatorState,
  projectState,
  replay,
  visibleCards,
  type CardInstanceId,
  type GameState,
  type Intent,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { formatEvents } from "@/lib/sim/client/log";
import { SCENARIOS, type ScenarioId } from "@/lib/sim/client/scenarios";
import {
  MatchSession,
  ReplayDriftError,
  type MatchSnapshot,
  type PersistedMatch,
  type WireLogEntry,
} from "@/lib/sim/online";

const SEATS: readonly Seat[] = ["p1", "p2"];

function otherSeat(seat: Seat): Seat {
  return seat === "p1" ? "p2" : "p1";
}

function scenarioSession(id: ScenarioId): MatchSession {
  const scenario = SCENARIOS[id];
  return MatchSession.fromConfig(scenario.config, scenario.defs, undefined, {
    initialIntents: scenario.intents,
  });
}

function starterSession(seed: number): MatchSession {
  const setup = starterMatchSetup(seed);
  return MatchSession.fromConfig(setup.config, setup.defs, undefined, { rules: setup.rules });
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hiddenInfo(state: GameState, seat: Seat) {
  const visible = visibleCards(state, seat);
  const hiddenCards = new Set<string>();
  const visibleDefs = new Set<string>();
  const hiddenDefs = new Set<string>();
  for (const [id, card] of Object.entries(state.cards)) {
    if (visible.has(id as CardInstanceId)) visibleDefs.add(card.defId);
    else {
      hiddenCards.add(id);
      hiddenDefs.add(card.defId);
    }
  }
  for (const defId of visibleDefs) hiddenDefs.delete(defId);
  hiddenDefs.delete(HIDDEN_DEF_ID);
  return { hiddenCards, hiddenDefs, visible };
}

function expectNoLeak(snapshot: MatchSnapshot, state: GameState, seat: Seat): void {
  const { hiddenCards, hiddenDefs } = hiddenInfo(state, seat);
  const json = JSON.stringify(snapshot);
  const tokens = json.match(/(?<![A-Za-z0-9])c\d+(?!\d)/g) ?? [];
  const leakedCards = [...new Set(tokens.filter((token) => hiddenCards.has(token)))];
  expect(leakedCards, `${seat} snapshot leaked hidden card ids`).toEqual([]);
  if (hiddenDefs.size > 0) {
    const pattern = new RegExp(
      `(?<![A-Za-z0-9_-])(?:${[...hiddenDefs].map(escapeRegExp).join("|")})(?![A-Za-z0-9_-])`,
    );
    expect(json.match(pattern), `${seat} snapshot leaked hidden defIds`).toBeNull();
  }
  for (const entry of snapshot.log) {
    expect(Object.keys(entry.intent).sort()).toEqual(["seat", "type"]);
  }
}

function checkEntryFormatting(entry: WireLogEntry, snapshot: MatchSnapshot, seat: Seat): void {
  const context = {
    view: snapshot.view,
    defs: snapshot.defs,
    viewer: seat,
    seen: entry.seen,
  };
  formatEvents(entry.events, context);
  for (const event of entry.events) {
    if (event.kind === "cardsDrawn" || event.kind === "drew") {
      const [line] = formatEvents([event], context);
      if (event.seat !== seat) {
        expect(line!.text).toContain(
          `${event.cards.length} ${event.cards.length === 1 ? "card" : "cards"}`,
        );
        expect(line!.text).toContain("drew ");
      } else {
        for (const cid of event.cards) {
          const defId = entry.seen[cid];
          if (defId !== undefined && snapshot.defs[defId] !== undefined) {
            expect(line!.text).toContain(snapshot.defs[defId]!.name);
          }
        }
      }
    }
    if (event.kind === "looked") {
      const [line] = formatEvents([event], context);
      expect(line!.text).toContain(`top ${event.count} ${event.count === 1 ? "card" : "cards"}`);
    }
    if (event.kind === "recycled") {
      const [line] = formatEvents([event], context);
      expect(line!.text).toContain(`${event.count} card`);
    }
  }
}

function expectSnapshotRedacted(session: MatchSession, seat: Seat): MatchSnapshot {
  const snapshot = session.snapshotFor(seat);
  expect(snapshot.seq).toBe(session.state.seq);
  expectNoLeak(snapshot, session.state, seat);
  return snapshot;
}

function pickProgressIntent(
  session: MatchSession,
): { readonly seat: Seat; readonly intent: IntentInput } | null {
  for (const seat of SEATS) {
    const legal = session.legalFor(seat).filter((intent) => intent.type !== "concede");
    if (legal.length === 0) continue;
    const pick =
      legal.find((intent) => intent.type === "passPriority") ??
      legal.find((intent) => intent.type === "passFocus") ??
      legal.find((intent) => intent.type === "decide") ??
      legal.find((intent) => intent.type === "mulligan" && intent.cardIds.length === 2) ??
      legal.find((intent) => intent.type === "mulligan" && intent.cardIds.length === 0) ??
      legal.find((intent) => intent.type === "chooseTurnOrder" && intent.order === "first") ??
      legal.find((intent) => intent.type === "chooseBattlefield") ??
      legal.find((intent) => intent.type === "startGame") ??
      legal.find((intent) => intent.type === "playCard") ??
      legal.find((intent) => intent.type === "hide") ??
      legal.find((intent) => intent.type === "activateAbility") ??
      legal.find((intent) => intent.type === "standardMove") ??
      legal.find((intent) => intent.type === "endTurn") ??
      legal[0];
    if (pick !== undefined) return { seat, intent: pick };
  }
  return null;
}

function expectUnchanged(
  session: MatchSession,
  before: {
    readonly state: GameState;
    readonly hash: string;
    readonly seq: number;
    readonly rng: GameState["rng"];
  },
): void {
  expect(session.state).toBe(before.state);
  expect(session.state.seq).toBe(before.seq);
  expect(session.state.rng).toEqual(before.rng);
  expect(session.stateHash()).toBe(before.hash);
}

function capture(session: MatchSession) {
  return {
    state: session.state,
    hash: session.stateHash(),
    seq: session.state.seq,
    rng: session.state.rng,
  };
}

describe.each([1, 7])("MatchSession starter seed %i", (seed) => {
  it("redacts snapshots for both seats while a real match advances", () => {
    const session = starterSession(seed);
    for (const seat of SEATS) expectSnapshotRedacted(session, seat);

    let applied = 0;
    for (let step = 0; step < 14; step++) {
      const choice = pickProgressIntent(session);
      if (choice === null) break;
      const result = session.apply(choice.seat, {
        intentId: `step-${step}`,
        expectedSeq: session.state.seq,
        intent: choice.intent,
      });
      expect(result.ok).toBe(true);
      if (!result.ok) break;
      expect(session.state.seq).toBe(step + 1);
      applied += 1;
      for (const seat of SEATS) {
        const snapshot = expectSnapshotRedacted(session, seat);
        expect(snapshot.log).toHaveLength(session.state.seq);
      }
    }
    expect(applied).toBeGreaterThan(8);

    for (const seat of SEATS) {
      const snapshot = expectSnapshotRedacted(session, seat);
      expect(snapshot.legal).toEqual(legalIntents(session.state, seat, session.defs));
      expect(snapshot.view).toEqual(projectState(session.state, seat));
      for (const entry of snapshot.log) checkEntryFormatting(entry, snapshot, seat);
    }
  });
});

describe("MatchSession scenario snapshots", () => {
  it.each(["decision-look-top", "decision-choose-objects", "decision-yes-no"] as const)(
    "redacts %s before and after the decision",
    (id) => {
      const session = scenarioSession(id);
      expect(session.state.pendingDecision).not.toBeNull();
      for (const seat of SEATS) expectSnapshotRedacted(session, seat);

      const decider = session.state.pendingDecision!.seat;
      const decideIntent = session.legalFor(decider).find((intent) => intent.type === "decide");
      expect(decideIntent).toBeDefined();
      const result = session.apply(decider, {
        intentId: "decide-1",
        expectedSeq: session.state.seq,
        intent: decideIntent!,
      });
      expect(result.ok).toBe(true);
      for (const seat of SEATS) {
        const snapshot = expectSnapshotRedacted(session, seat);
        expect(snapshot.legal).toEqual(legalIntents(session.state, seat, session.defs));
        for (const entry of snapshot.log) checkEntryFormatting(entry, snapshot, seat);
      }
    },
  );

  it("redacts interactive setup picks until both seats choose", () => {
    const setup = starterMatchSetup(7);
    const session = MatchSession.fromConfig(
      { ...setup.config, setup: "interactive" },
      setup.defs,
      undefined,
      { rules: setup.rules },
    );
    expect(session.state.turn.phase).toBe("battlefield");
    for (const seat of SEATS) expectSnapshotRedacted(session, seat);

    const p1Pick = session
      .legalFor("p1")
      .find((intent) => intent.type === "chooseBattlefield" && intent.index === 2);
    expect(p1Pick).toBeDefined();
    expect(
      session.apply("p1", { intentId: "pick-p1", expectedSeq: 0, intent: p1Pick! }),
    ).toMatchObject({ ok: true, seq: 1 });
    const p2AfterP1 = expectSnapshotRedacted(session, "p2");
    expect(p2AfterP1.view.setup?.picks.p1).toBeNull();
    expect(p2AfterP1.view.setup?.options.p1).toEqual([]);

    const p2Pick = session.legalFor("p2").find((intent) => intent.type === "chooseBattlefield");
    expect(p2Pick).toBeDefined();
    expect(
      session.apply("p2", { intentId: "pick-p2", expectedSeq: 1, intent: p2Pick! }),
    ).toMatchObject({ ok: true, seq: 2 });
    for (const seat of SEATS) expectSnapshotRedacted(session, seat);
    expect(session.state.turn.phase).toBe("turnOrder");

    const coinWinner = session.state.setup!.coinWinner!;
    const order = session
      .legalFor(coinWinner)
      .find((intent) => intent.type === "chooseTurnOrder" && intent.order === "first");
    expect(order).toBeDefined();
    expect(
      session.apply(coinWinner, { intentId: "order", expectedSeq: 2, intent: order! }),
    ).toMatchObject({ ok: true });
    for (const seat of SEATS) expectSnapshotRedacted(session, seat);
  });

  it("redacts a conceded match and leaves no legal intents", () => {
    const session = scenarioSession("main-phase");
    for (const seat of SEATS) expectSnapshotRedacted(session, seat);
    const result = session.apply("p2", {
      intentId: "concede-1",
      expectedSeq: session.state.seq,
      intent: { type: "concede", seat: "p2" },
    });
    expect(result.ok).toBe(true);
    expect(session.state.status).toMatchObject({
      kind: "finished",
      winner: "p1",
      reason: "concede",
    });
    for (const seat of SEATS) {
      const snapshot = expectSnapshotRedacted(session, seat);
      expect(snapshot.legal).toEqual([]);
      for (const entry of snapshot.log) checkEntryFormatting(entry, snapshot, seat);
    }
  });
});

describe("MatchSession.apply", () => {
  it("accepts legal intents and dedupes a repeated intentId without advancing", () => {
    const session = scenarioSession("opening");
    const seat = session.state.turn.mulliganSeat!;
    const legal = session.legalFor(seat).find((intent) => intent.type === "mulligan")!;
    const first = session.apply(seat, { intentId: "mulligan-1", expectedSeq: 0, intent: legal });
    expect(first).toMatchObject({ ok: true, seq: 1, duplicate: false });
    if (first.ok) {
      expect(first.entries.p1.intent).toEqual({ type: "mulligan", seat });
      expect(Object.keys(first.entries.p1.intent).sort()).toEqual(["seat", "type"]);
      expect(first.entries.p2.intent).toEqual({ type: "mulligan", seat });
    }
    const after = capture(session);
    const duplicate = session.apply(seat, {
      intentId: "mulligan-1",
      expectedSeq: 0,
      intent: legal,
    });
    expect(duplicate).toMatchObject({ ok: true, duplicate: true, seq: 1 });
    if (duplicate.ok) expect(duplicate.events).toEqual([]);
    expectUnchanged(session, after);
    expect(session.state.seq).toBe(1);
  });

  it("rejects a forged seat as seat_mismatch and leaves state intact", () => {
    const session = scenarioSession("opening");
    const seat = session.state.turn.mulliganSeat!;
    const legal = session.legalFor(seat).find((intent) => intent.type === "mulligan")!;
    const before = capture(session);
    const result = session.apply(otherSeat(seat), {
      intentId: "forged",
      expectedSeq: 0,
      intent: legal,
    });
    expect(result).toMatchObject({ ok: false, code: "seat_mismatch", seq: 0 });
    if (!result.ok) expect(result.message).toMatch(/seat/i);
    expectUnchanged(session, before);
  });

  it("rejects a stale expectedSeq as stale_seq and leaves state intact", () => {
    const session = scenarioSession("opening");
    const seat = session.state.turn.mulliganSeat!;
    const legal = session.legalFor(seat).find((intent) => intent.type === "mulligan")!;
    const before = capture(session);
    const result = session.apply(seat, { intentId: "stale", expectedSeq: 99, intent: legal });
    expect(result).toMatchObject({ ok: false, code: "stale_seq", seq: 0 });
    if (!result.ok) expect(result.message).toContain("99");
    expectUnchanged(session, before);
  });

  it("rejects hidden and unknown card references as invalid_reference", () => {
    const session = scenarioSession("main-phase");
    // p1 acts, so its own hand is visible; use p2's hidden hand id.
    const hidden = session.state.players.p2.hand[0]!;
    const before = capture(session);
    const hiddenResult = session.apply("p1", {
      intentId: "hidden-ref",
      expectedSeq: session.state.seq,
      intent: { type: "hide", seat: "p1", cardId: hidden, battlefieldId: "c1" },
    });
    expect(hiddenResult).toMatchObject({ ok: false, code: "invalid_reference" });
    expectUnchanged(session, before);

    const unknownResult = session.apply("p1", {
      intentId: "unknown-ref",
      expectedSeq: session.state.seq,
      intent: { type: "playCard", seat: "p1", cardId: "c999999" },
    });
    expect(unknownResult).toMatchObject({ ok: false, code: "invalid_reference" });
    expectUnchanged(session, before);
  });

  it("rejects invalid intents as invalid_intent and leaves state intact", () => {
    const session = scenarioSession("main-phase");
    const before = capture(session);
    const bogus = session.apply("p1", {
      intentId: "bogus",
      expectedSeq: session.state.seq,
      intent: { type: "bogus", seat: "p1" } as unknown as IntentInput,
    });
    expect(bogus).toMatchObject({ ok: false, code: "invalid_intent" });
    expectUnchanged(session, before);

    const wrongShape = session.apply("p1", {
      intentId: "wrong-shape",
      expectedSeq: session.state.seq,
      intent: { type: "mulligan", seat: "p1", cardIds: "nope" } as unknown as IntentInput,
    });
    expect(wrongShape).toMatchObject({ ok: false, code: "invalid_intent" });
    expectUnchanged(session, before);
  });

  it("rejects anything after the game ended as game_over", () => {
    const session = scenarioSession("main-phase");
    const concede = session.apply("p2", {
      intentId: "concede",
      expectedSeq: session.state.seq,
      intent: { type: "concede", seat: "p2" },
    });
    expect(concede.ok).toBe(true);
    const before = capture(session);
    const result = session.apply("p1", {
      intentId: "after-game",
      expectedSeq: session.state.seq,
      intent: { type: "concede", seat: "p1" },
    });
    expect(result).toMatchObject({ ok: false, code: "game_over", seq: session.state.seq });
    expectUnchanged(session, before);
    const stale = session.apply("p1", {
      intentId: "after-game-stale",
      expectedSeq: 0,
      intent: { type: "concede", seat: "p1" },
    });
    expect(stale).toMatchObject({ ok: false, code: "game_over" });
    expectUnchanged(session, before);
  });

  it("replays its canonical log into the same final hash", () => {
    const session = starterSession(7);
    for (let step = 0; step < 6; step++) {
      const choice = pickProgressIntent(session);
      expect(choice).not.toBeNull();
      const result = session.apply(choice!.seat, {
        intentId: `replay-${step}`,
        expectedSeq: session.state.seq,
        intent: choice!.intent,
      });
      expect(result.ok).toBe(true);
    }
    const log = session.reconstructIntents();
    expect(log).toHaveLength(6);
    const replayed = replay(session.config, log, session.defs);
    expect(replayed.state.seq).toBe(session.state.seq);
    expect(hashState(replayed.state)).toBe(session.stateHash());
    expect(replayed.state).toEqual(session.state);
  });

  it("restores from a persisted record and detects replay drift", () => {
    const session = starterSession(7);
    for (let step = 0; step < 4; step++) {
      const choice = pickProgressIntent(session);
      expect(choice).not.toBeNull();
      const result = session.apply(choice!.seat, {
        intentId: `persist-${step}`,
        expectedSeq: session.state.seq,
        intent: choice!.intent,
      });
      expect(result.ok).toBe(true);
    }
    const record: PersistedMatch = {
      id: "match-persisted-1",
      config: session.config,
      intents: session.reconstructIntents(),
      defsHash: hashValue(session.defs),
      finalHash: session.stateHash(),
      seq: session.state.seq,
      status: session.state.status.kind === "finished" ? "finished" : "playing",
    };
    const restored = MatchSession.fromPersisted(record, session.defs);
    expect(restored.matchId).toBe("match-persisted-1");
    expect(restored.stateHash()).toBe(session.stateHash());
    expect(restored.state.seq).toBe(session.state.seq);
    expect(restored.reconstructIntents()).toEqual(record.intents);

    const expectDrift = (mutate: (value: PersistedMatch) => PersistedMatch) => {
      let caught: unknown;
      try {
        MatchSession.fromPersisted(mutate(record), session.defs);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(ReplayDriftError);
      expect((caught as ReplayDriftError).code).toBe("replay_drift");
    };
    expectDrift((value) => ({ ...value, finalHash: "0000000000000000" }));
    expectDrift((value) => ({ ...value, defsHash: "0000000000000000" }));
    expectDrift((value) => ({ ...value, seq: (value.seq ?? 0) + 1 }));

    const tampered: PersistedMatch = {
      ...record,
      intents: [...record.intents, { type: "concede", seat: "p1", expectedSeq: 999 } as Intent],
    };
    expect(() => MatchSession.fromPersisted(tampered, session.defs)).toThrow(ReplayDriftError);
  });

  it("caches legalFor per state and exposes redacted log entries by index", () => {
    const session = scenarioSession("main-phase");
    const first = session.legalFor("p1");
    expect(session.legalFor("p1")).toBe(first);
    expect(first).toEqual(legalIntents(session.state, "p1", session.defs));
    expect(session.snapshotFor("p1").view).toEqual(projectState(session.state, "p1"));
    const snapshot = session.snapshotFor("p1");
    expect(session.entryFor("p1", 0)).toEqual(snapshot.log[0]);
    expect(() => session.entryFor("p1", 999)).toThrow();
    const spectator = session.snapshotForSpectator();
    expect(spectator.view).toEqual(projectSpectatorState(session.state));
    expect(spectator.legal).toEqual([]);
    for (const entry of spectator.log) expect(entry.seen).toEqual({});
    expect(session.entryForSpectator(0)).toEqual(spectator.log[0]);
    expect(() => session.entryForSpectator(999)).toThrow();

    const endTurn = session.legalFor("p1").find((intent) => intent.type === "endTurn");
    expect(endTurn).toBeDefined();
    const result = session.apply("p1", {
      intentId: "end-turn",
      expectedSeq: session.state.seq,
      intent: endTurn!,
    });
    expect(result.ok).toBe(true);
    expect(session.legalFor("p1")).not.toBe(first);
    expect(session.legalFor("p1")).toEqual(legalIntents(session.state, "p1", session.defs));
  });
});
