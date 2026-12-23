/** #1302: as situações da busca na mesa, como transições puras. */
import { describe, expect, it } from "vitest";
import {
  ENTER_SECONDS,
  IDLE,
  elapsedSeconds,
  isQuiet,
  remainingSeconds,
  searchReducer,
  type Search,
  type SearchEvent,
} from "@/app/play/search-model";

const run = (events: readonly SearchEvent[], from: Search = IDLE): Search =>
  events.reduce(searchReducer, from);

const start: SearchEvent = { type: "start", mode: "casual", deckKey: "starter:annie" };
const searching = () => run([start, { type: "waiting", now: 1_000 }]);
const found = () =>
  run(
    [
      {
        type: "found",
        now: 10_000,
        roomCode: "ROOM2345",
        seat: "p1",
        opponent: { name: "mirella.deck", legend: "Irelia - Blade Dancer" },
      },
    ],
    searching(),
  );

describe("connecting and searching", () => {
  it("connects first and only counts time once the server has you in the queue", () => {
    const connecting = run([start]);
    expect(connecting).toMatchObject({ phase: "searching", joined: false });
    expect(elapsedSeconds(connecting, 5_000)).toBe(0);
    expect(elapsedSeconds(searching(), 13_000)).toBe(12);
  });

  it("turns quiet after 60 seconds with nobody", () => {
    expect(isQuiet(searching(), 60_999)).toBe(false);
    expect(isQuiet(searching(), 61_000)).toBe(true);
  });

  it("keeps the Ranked points the server reports", () => {
    const state = run([start, { type: "waiting", now: 0, rating: 1688 }]);
    expect(state).toMatchObject({ rating: 1688 });
  });

  it("goes back to the table when cancelled", () => {
    expect(run([{ type: "cancelled" }], searching())).toMatchObject({
      phase: "idle",
      notice: null,
      cancelled: true,
    });
  });
});

describe("connection lost while searching", () => {
  it("pauses the clock and resumes it from the same second", () => {
    const paused = run([{ type: "dropped", now: 31_000 }], searching());
    expect(paused).toMatchObject({ phase: "searching", paused: true });
    expect(elapsedSeconds(paused, 90_000)).toBe(30);
    expect(isQuiet(paused, 90_000)).toBe(false);
    const back = run([{ type: "waiting", now: 40_000 }], paused);
    expect(back).toMatchObject({ paused: false });
    expect(elapsedSeconds(back, 45_000)).toBe(35);
  });

  it("gives up as an unreachable server", () => {
    const state = run(
      [
        { type: "dropped", now: 2_000 },
        { type: "failed", code: "network" },
      ],
      searching(),
    );
    expect(state).toMatchObject({ phase: "idle", notice: { kind: "noserver" } });
  });
});

describe("failures", () => {
  it.each([
    ["network", "noserver"],
    ["rate_limited", "rate"],
    ["unsupported_version", "newver"],
    ["storage_error", "server"],
  ])("%s becomes the %s notice", (code, kind) => {
    expect(run([{ type: "failed", code, message: "Try again later" }], searching())).toMatchObject({
      phase: "idle",
      notice: { kind },
    });
  });

  it("drops the notice when dismissed", () => {
    const state = run([{ type: "failed", code: "network" }, { type: "dismiss" }], searching());
    expect(state).toMatchObject({ phase: "idle", notice: null });
  });
});

describe("match found", () => {
  it("counts down from the start", () => {
    expect(remainingSeconds(found(), 10_000)).toBe(ENTER_SECONDS);
    expect(remainingSeconds(found(), 12_000)).toBe(ENTER_SECONDS - 2);
    expect(remainingSeconds(found(), 30_000)).toBe(0);
  });

  it("stops the count while the opponent is away", () => {
    const away = run([{ type: "presence", connected: false, now: 12_000 }], found());
    expect(away).toMatchObject({ connected: false });
    expect(remainingSeconds(away, 20_000)).toBe(ENTER_SECONDS - 2);
    const back = run([{ type: "presence", connected: true, now: 20_000 }], away);
    expect(remainingSeconds(back, 21_000)).toBe(ENTER_SECONDS - 3);
  });

  it("searches again when the opponent leaves before the start", () => {
    const state = run(
      [{ type: "start", mode: "casual", deckKey: "starter:annie", left: "mirella.deck" }],
      found(),
    );
    expect(state).toMatchObject({
      phase: "searching",
      notice: { kind: "left", name: "mirella.deck" },
    });
  });
});
