import { describe, expect, it } from "vitest";
import { starterMatchSetup } from "@/lib/sim/cards";
import { projectSpectatorState, projectState, type Seat } from "@/lib/sim/engine";
import { knownDefs, MatchSession } from "@/lib/sim/online";

const SEATS: readonly Seat[] = ["p1", "p2"];
const BATTLEFIELDS: Readonly<Record<Seat, readonly string[]>> = {
  p1: ["void-gate", "windswept-hillock", "grove-of-the-god-willow"],
  p2: ["trifarian-war-camp", "altar-to-unity", "navori-fighting-pit"],
};
const OPPONENT: Readonly<Record<Seat, Seat>> = { p1: "p2", p2: "p1" };

function interactiveSession(seed = 7): MatchSession {
  const setup = starterMatchSetup(seed);
  return MatchSession.fromConfig({ ...setup.config, setup: "interactive" }, setup.defs, undefined, {
    rules: setup.rules,
  });
}

describe("#973 online setup battlefield defs", () => {
  it("knownDefs includes the viewer's battlefield options and never the opponent's", () => {
    const setup = starterMatchSetup(7);
    const session = interactiveSession(7);
    expect(setup.config.players.p1.battlefields).toEqual(BATTLEFIELDS.p1);
    expect(setup.config.players.p2.battlefields).toEqual(BATTLEFIELDS.p2);
    for (const seat of SEATS) {
      const view = projectState(session.state, seat);
      expect(view.setup?.options[seat]).toEqual(BATTLEFIELDS[seat]);
      expect(view.setup?.options[OPPONENT[seat]]).toEqual([]);
      const defs = knownDefs(view, setup.defs, {});
      for (const defId of BATTLEFIELDS[seat]) {
        expect(defs[defId]?.name, `${seat} knows ${defId}`).toBeTruthy();
      }
      for (const defId of BATTLEFIELDS[OPPONENT[seat]]) {
        expect(defs[defId], `${seat} hides ${defId}`).toBeUndefined();
      }
    }
  });

  it("setup snapshots and incremental frames carry the viewer's battlefield defs without opponent leaks", () => {
    const session = interactiveSession(7);
    for (const seat of SEATS) {
      const snapshot = session.snapshotFor(seat);
      for (const defId of BATTLEFIELDS[seat]) {
        expect(snapshot.defs[defId]?.name).toBeTruthy();
      }
      for (const defId of BATTLEFIELDS[OPPONENT[seat]]) {
        expect(snapshot.defs[defId]).toBeUndefined();
      }
      expect(snapshot.view.setup?.options[OPPONENT[seat]]).toEqual([]);
      expect(
        snapshot.legal.some((intent) => intent.type === "chooseBattlefield"),
        `${seat} can choose a battlefield`,
      ).toBe(true);
    }

    const before = {
      p1: session.snapshotFor("p1").defs,
      p2: session.snapshotFor("p2").defs,
    };
    const pick = session
      .legalFor("p1")
      .find((intent) => intent.type === "chooseBattlefield" && intent.index === 2);
    expect(pick).toBeDefined();
    expect(
      session.apply("p1", { intentId: "pick-p1", expectedSeq: 0, intent: pick! }),
    ).toMatchObject({ ok: true, seq: 1 });
    for (const seat of SEATS) {
      const delta = session.incrementalStateFor(seat, before[seat]);
      for (const defId of BATTLEFIELDS[seat]) {
        expect(delta.defs[defId]?.name).toBeTruthy();
      }
      for (const defId of BATTLEFIELDS[OPPONENT[seat]]) {
        expect(delta.defs[defId]).toBeUndefined();
        expect(delta.defsAdded[defId]).toBeUndefined();
      }
      expect(delta.view.setup?.options[OPPONENT[seat]]).toEqual([]);
      const frame = session.stateFrameFor(seat);
      for (const defId of BATTLEFIELDS[seat]) {
        expect(frame.defs[defId]?.name).toBeTruthy();
      }
      for (const defId of BATTLEFIELDS[OPPONENT[seat]]) {
        expect(frame.defs[defId]).toBeUndefined();
      }
    }
  });

  it("keeps both seats' battlefield defs out of spectator views, snapshots and frames", () => {
    const setup = starterMatchSetup(7);
    const session = interactiveSession(7);
    const spectatorView = projectSpectatorState(session.state);
    expect(spectatorView.setup?.options).toEqual({ p1: [], p2: [] });
    expect(spectatorView.setup?.picks).toEqual({ p1: null, p2: null });
    const spectatorDefs = knownDefs(spectatorView, setup.defs, {});
    const spectatorSnapshot = session.snapshotForSpectator();
    for (const defId of [...BATTLEFIELDS.p1, ...BATTLEFIELDS.p2]) {
      expect(spectatorDefs[defId]).toBeUndefined();
      expect(spectatorSnapshot.defs[defId]).toBeUndefined();
    }
    const pick = session.legalFor("p1").find((intent) => intent.type === "chooseBattlefield");
    expect(pick).toBeDefined();
    session.apply("p1", { intentId: "pick-p1", expectedSeq: 0, intent: pick! });
    const frame = session.spectatorStateFrame();
    for (const defId of [...BATTLEFIELDS.p1, ...BATTLEFIELDS.p2]) {
      expect(frame.defs[defId]).toBeUndefined();
    }
    expect(frame.view.setup?.options).toEqual({ p1: [], p2: [] });
    expect(frame.view.setup?.picks).toEqual({ p1: null, p2: null });
  });
});
