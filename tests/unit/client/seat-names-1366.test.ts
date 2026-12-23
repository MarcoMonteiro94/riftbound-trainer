import { describe, expect, it } from "vitest";
import { buildTableView } from "@/lib/sim/client";
import { formatEvents } from "@/lib/sim/client/log";
import { deriveSpotlight } from "@/lib/sim/client/online/focus-cues";
import { createSpectatorMatchController } from "@/lib/sim/client/online/spectator-controller";
import { latchSeatNames, resolveSeatNames } from "@/lib/sim/client/seat-names";
import { SCENARIOS } from "@/lib/sim/client/scenarios";
import { MatchSession, PROTOCOL_VERSION } from "@/lib/sim/online";
import type { OnlineConnection } from "@/lib/sim/online/connection";

const LONG = "Bartholomew Maximilian Fitzgerald The IV";
const scenario = SCENARIOS.incinerate;
const session = () =>
  MatchSession.fromConfig(scenario.config, scenario.defs, undefined, {
    initialIntents: scenario.intents,
  });

describe("resolveSeatNames (#1366)", () => {
  it("uses the names, trimmed", () => {
    expect(resolveSeatNames({ p1: " SilverParry ", p2: "Ana" })).toEqual({
      p1: "SilverParry",
      p2: "Ana",
    });
  });

  it.each([undefined, null, "", "   ", "Player", "Player 1"])(
    "falls back to the seat label for %j",
    (name) => {
      expect(resolveSeatNames({ p1: name, p2: "Ana" })).toEqual({ p1: "Player 1", p2: "Ana" });
    },
  );

  it("adds the seat beside equal names", () => {
    expect(resolveSeatNames({ p1: "Ana", p2: "Ana " })).toEqual({
      p1: "Ana (Player 1)",
      p2: "Ana (Player 2)",
    });
  });

  it("keeps a 40 character name whole (cutting is CSS)", () => {
    expect(LONG).toHaveLength(40);
    expect(resolveSeatNames({ p1: LONG, p2: "Ana" }).p1).toBe(LONG);
  });

  it("latches a name: a later placeholder never brings Player 1 back", () => {
    const first = latchSeatNames({}, { p1: "Ana", p2: "Player 2" });
    const next = latchSeatNames(first, { p1: "Player 1", p2: "Bia" });
    expect(resolveSeatNames(next)).toEqual({ p1: "Ana", p2: "Bia" });
    expect(latchSeatNames(next, { p1: "", p2: "Bia" })).toBe(next);
  });
});

const names = { p1: "SilverParry", p2: "Ana" } as const;

describe("the spectator texts use the names (#1366)", () => {
  const view = session().snapshotForSpectator().view;
  const events = session()
    .snapshotForSpectator()
    .log.flatMap((entry) => entry.events);

  it("in the turn log", () => {
    const text = formatEvents(events, {
      view,
      defs: scenario.defs,
      viewer: "p1",
      spectator: true,
      playerNames: names,
    })
      .map((line) => line.text)
      .join("\n");
    expect(text).toContain("SilverParry");
    expect(text).not.toMatch(/Player [12]/);
  });

  it("in the table view: titles, turn, Controlled by and the Showdown line", () => {
    const table = buildTableView(view, scenario.defs, "p1", undefined, {
      spectator: true,
      seatNames: names,
    });
    expect([table.you.title, table.opponent.title]).toEqual(["SilverParry", "Ana"]);
    expect(table.turnText).toContain(`${names[table.turnPlayer]}'s turn`);
    expect(JSON.stringify(table)).not.toMatch(/Player [12]/);
  });

  it("in the Spotlight state, live and finished", () => {
    const input = { seat: null, legalIntents: [], spectator: true, seatNames: names } as const;
    expect(JSON.stringify(deriveSpotlight({ ...input, view }))).not.toMatch(/Player [12]/);
    const finished = deriveSpotlight({
      ...input,
      view: { ...view, status: { kind: "finished", winner: "p1", reason: "victory" } },
    });
    expect(finished?.detail).toBe("SilverParry wins.");
    expect(JSON.stringify(finished)).not.toMatch(/Player [12]/);
  });
});

describe("spectator controller seat names (#1366)", () => {
  const presence = (p1: string, p2: string, connected = true) => ({
    seats: { p1: { connected, name: p1 }, p2: { connected: true, name: p2 } },
    spectators: 1,
  });

  it("keeps the names when a player drops and returns a stable object", () => {
    const controller = createSpectatorMatchController({
      connection: { status: "connected" } as OnlineConnection,
      initial: { ...session().snapshotForSpectator(), presence: presence("Ana", "Bia") },
    });
    const before = controller.getSeatNames();
    expect(before).toEqual({ p1: "Ana", p2: "Bia" });
    controller.applyServerMessage({
      type: "presence",
      v: PROTOCOL_VERSION,
      presence: presence("Player 1", "Bia", false),
    });
    expect(controller.getSeatNames()).toBe(before);
  });
});
