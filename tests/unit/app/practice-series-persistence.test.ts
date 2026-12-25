// @vitest-environment jsdom
/** O que a mesa grava num jogo de melhor de 3 contra o bot (#1498). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMatchController } from "@/lib/sim/client";
import { readActiveMatch, readMatchResults, writeActiveMatch } from "@/lib/sim/client";
import { localSeriesMatch, newLocalSeries } from "@/lib/sim/client/local-series";
import { practiceDeckList, practiceMatchSetup } from "@/lib/sim/client/practice-decks";
import { persistMatch, type SeriesPersist } from "@/app/practice/practice-persistence";
import type { PracticeSetup } from "@/app/practice/practice-params";

const SETUP: PracticeSetup = { kind: "seed", seed: 7, bestOf: 3 };
const HREF = "/practice?seed=7&bestOf=3";

function game() {
  const record = newLocalSeries("k", "s", {
    p1: practiceDeckList("annie"),
    p2: practiceDeckList("garen"),
  });
  const match = localSeriesMatch(practiceMatchSetup(7, { p1: "annie", p2: "garen" }), record, {
    seed: 7,
  });
  return { match, controller: createMatchController({ ...match, viewer: "p1" }) };
}

function hooks(match: ReturnType<typeof game>["match"], open: boolean, recorded = false) {
  return {
    key: "series-key:g1",
    config: match.config,
    defs: match.defs,
    resultId: "s-g1",
    recorded,
    finished: vi.fn(() => open),
    reopened: vi.fn(),
  } satisfies SeriesPersist;
}

beforeEach(() => window.localStorage.clear());

describe("persistMatch in a best of 3", () => {
  it("records each game under its id and keeps the match in progress between games", () => {
    const { match, controller } = game();
    const series = hooks(match, true);
    persistMatch(controller, { setup: SETUP, series });
    controller.dispatch({ type: "concede", seat: "p1" });
    expect(readMatchResults().map((result) => [result.id, result.href])).toEqual([["s-g1", HREF]]);
    expect(series.finished).toHaveBeenCalled();
    expect(readActiveMatch()).toMatchObject({ key: "series-key:g1", href: HREF });
  });

  it("drops the match in progress once the series is over", () => {
    const { match, controller } = game();
    persistMatch(controller, { setup: SETUP, series: hooks(match, false) });
    controller.dispatch({ type: "concede", seat: "p1" });
    expect(readActiveMatch()).toBeNull();
  });

  it("does not record a restored game again, nor touch another match", () => {
    const { match, controller } = game();
    controller.dispatch({ type: "concede", seat: "p1" });
    const other = {
      v: 1 as const,
      key: "other",
      href: "/practice?seed=1",
      label: "Other",
      vs: "bot" as const,
      turn: 1,
      intents: [],
      applied: 0,
      hash: "x",
    };
    writeActiveMatch(other);
    persistMatch(controller, { setup: SETUP, series: hooks(match, false, true) });
    expect(readMatchResults()).toEqual([]);
    expect(readActiveMatch()?.key).toBe("other");
  });

  it("says when a finished game is taken back", () => {
    // Only a loss on points can be undone, so the finished state is put on by hand.
    const { match, controller } = game();
    for (const seat of ["p1", "p2"] as const) {
      controller.dispatch(
        controller.legalIntents(seat).find((i) => i.type === "chooseBattlefield")!,
      );
    }
    const playing = controller.getState();
    let state = playing;
    let applied = 2;
    let notify = () => {};
    const fake = {
      ...controller,
      getState: () => state,
      exportHistory: () => ({ ...controller.exportHistory(), applied }),
      subscribe: (listener: () => void) => {
        notify = listener;
        return () => {};
      },
    };
    const series = hooks(match, true);
    persistMatch(fake, { setup: SETUP, series });
    state = { ...playing, status: { kind: "finished", winner: "p2", reason: "victory" } };
    applied = 3;
    notify();
    expect(series.finished).toHaveBeenCalledTimes(1);
    state = playing;
    applied = 2;
    notify();
    expect(series.reopened).toHaveBeenCalledTimes(1);
    expect(readMatchResults()).toEqual([]);
  });
});
