import { describe, expect, it } from "vitest";
import type { Seat } from "@/lib/sim/engine";
import type { DeckList } from "@/lib/sim/cards";
import {
  concedeSeries,
  endGame,
  newSeries,
  nextGameSetup,
  requestSeriesConcede,
  seriesPhase,
  seriesView,
  seriesWins,
  startGame,
  submitSideboard,
  usedBattlefields,
  abandonedSeriesResult,
  type ApplySideboard,
  type SeriesState,
} from "@/lib/sim/online";
import { duelConfig } from "../engine/fixtures/decks";

const TIMING = { sideboardMs: 180_000, drawMs: 30_000 };

const list = (seat: Seat): DeckList => ({
  legend: `${seat} legend`,
  champion: `${seat} champion`,
  mainDeck: [{ name: `${seat} main`, count: 39 }],
  runes: [{ name: "rune", count: 12 }],
  battlefields: ["a", "b", "c"],
  sideboard: [
    { name: `${seat} side`, count: 2 },
    { name: `${seat} tech`, count: 1 },
  ],
});

const snapshot = (seat: Seat) => ({
  list: list(seat),
  meta: { name: seat, legend: "l", champion: "c" },
  cosmetics: { playmat: "p", cardback: "c" },
  cardArts: {},
});

/** Stand-in for #1486: records the changes in the main deck, one for one. */
const apply: ApplySideboard = (current, { swaps = [] }) => {
  if (swaps.some((swap) => swap.in === "banned")) return { ok: false, reason: "banned is banned" };
  return {
    ok: true,
    list: { ...current, mainDeck: swaps.map((swap) => ({ name: swap.in, count: 1 })) },
  };
};

function series(): SeriesState {
  return startGame(newSeries("s1", { p1: snapshot("p1"), p2: snapshot("p2") } as never), "g1");
}

interface End {
  readonly winner: Seat | null;
  readonly firstPlayer?: Seat;
  readonly reason?: "victory" | "concede";
  readonly used?: Partial<Record<Seat, string>>;
  readonly points?: Record<Seat, number>;
}

function end(state: SeriesState, end: End, now = 1000): SeriesState {
  return endGame(
    state,
    {
      matchId: state.games.at(-1)!.matchId,
      winner: end.winner,
      firstPlayer: end.firstPlayer ?? "p1",
      reason: end.reason ?? "victory",
      used: end.used ?? { p1: "a", p2: "b" },
      ...(end.points === undefined ? {} : { points: end.points }),
    },
    now,
    TIMING,
  );
}

const nextGame = (state: SeriesState) => startGame(state, `g${state.games.length + 1}`);

describe("best of 3 series rules (#1487)", () => {
  it("ends 2–0 after two wins", () => {
    let state = end(series(), { winner: "p1" });
    expect(seriesPhase(state)).toBe("between");
    state = end(nextGame(state), { winner: "p1", used: { p1: "c", p2: "c" } });
    expect(seriesPhase(state)).toBe("over");
    expect(state.winner).toBe("p1");
    expect(state.endedBy).toBe("games");
    expect(seriesWins(state)).toEqual({ p1: 2, p2: 0 });
  });

  it("keeps the points of each game for the result screens (#1488)", () => {
    let state = end(series(), { winner: "p1", points: { p1: 8, p2: 5 } });
    state = end(nextGame(state), { winner: "p2" });
    for (const viewer of ["p1", null] as const) {
      expect(seriesView(state, viewer).games).toEqual([
        { matchId: "g1", done: true, winner: "p1", points: { p1: 8, p2: 5 } },
        // Stored before points existed, or ended without them.
        { matchId: "g2", done: true, winner: "p2" },
      ]);
    }
  });

  it("goes to a third game at 1–1 and ends 2–1", () => {
    let state = end(series(), { winner: "p1" });
    state = end(nextGame(state), { winner: "p2" });
    expect(seriesPhase(state)).toBe("between");
    state = end(nextGame(state), { winner: "p2" });
    expect(state.winner).toBe("p2");
    expect(seriesWins(state)).toEqual({ p1: 1, p2: 2 });
    expect(state.games.map((game) => game.matchId)).toEqual(["g1", "g2", "g3"]);
  });

  it("does not count a draw, keeps who began and opens no sideboarding", () => {
    let state = end(series(), { winner: null, firstPlayer: "p2" });
    expect(seriesWins(state)).toEqual({ p1: 0, p2: 0 });
    expect(seriesPhase(state)).toBe("between");
    expect(state.between).toMatchObject({ sideboarding: false, deadlineAt: 31_000 });
    expect(nextGameSetup(state)).toEqual({ firstPlayer: "p2" });
    const refused = submitSideboard(
      state,
      "p1",
      { game: 2, swaps: [{ out: "x", in: "y" }] },
      apply,
    );
    expect(refused).toMatchObject({ ok: false, code: "not_allowed" });
    expect(submitSideboard(state, "p1", { game: 2, swaps: [] }, apply).ok).toBe(true);
    state = end(nextGame(state), { winner: "p1" });
    expect(seriesWins(state)).toEqual({ p1: 1, p2: 0 });
  });

  it("removes both used battlefields only after a game with a winner (488.5)", () => {
    let state = end(series(), { winner: null, used: { p1: "a", p2: "b" } });
    expect(state.used).toEqual({ p1: [], p2: [] });
    state = end(nextGame(state), { winner: "p1", used: { p1: "a", p2: "b" } });
    expect(nextGameSetup(state).removedBattlefields).toEqual({ p1: ["a"], p2: ["b"] });
    state = end(nextGame(state), { winner: "p2", used: { p1: "b", p2: "c" } });
    expect(state.used).toEqual({ p1: ["a", "b"], p2: ["b", "c"] });
  });

  it("keeps the battlefields of a game conceded before they were revealed", () => {
    const state = end(series(), { winner: "p1", reason: "concede", used: {} });
    expect(state.used).toEqual({ p1: [], p2: [] });
    expect(nextGameSetup(state)).toEqual({ turnOrderChooser: "p2" });
  });

  it("lets the loser of the previous game choose the turn order", () => {
    expect(nextGameSetup(series())).toEqual({});
    const state = end(series(), { winner: "p2" });
    expect(nextGameSetup(state).turnOrderChooser).toBe("p1");
    expect(seriesView(state, "p1").between!.chooser).toBe("p1");
  });

  it("derives the used battlefields from the setup intents", () => {
    const config = { ...duelConfig(1), removedBattlefields: { p1: ["a-bf-1"] } };
    expect(
      usedBattlefields(config, [
        { type: "chooseBattlefield", seat: "p1", index: 1 },
        { type: "chooseBattlefield", seat: "p2", index: 0 },
      ]),
    ).toEqual({ p1: "a-bf-3", p2: "b-bf-1" });
    // Only one pick: nothing was revealed.
    expect(usedBattlefields(config, [{ type: "chooseBattlefield", seat: "p1", index: 0 }])).toEqual(
      {},
    );
  });

  it("swaps on top of the previous game's list and keeps it for silent players", () => {
    let state = end(series(), { winner: "p1" });
    const first = submitSideboard(
      state,
      "p2",
      { game: 2, swaps: [{ out: "p2 main", in: "p2 side" }] },
      apply,
    );
    if (!first.ok) throw new Error(first.message);
    state = nextGame(first.series);
    expect(state.lists.p2.mainDeck).toEqual([{ name: "p2 side", count: 1 }]);
    expect(state.lists.p1).toEqual(list("p1"));
    state = nextGame(end(state, { winner: "p2" }));
    // Game 3 with nothing sent: the list of game 2, not the registered one.
    expect(state.lists.p2.mainDeck).toEqual([{ name: "p2 side", count: 1 }]);
    expect(state.decks.p2.list).toEqual(list("p2"));
  });

  it("refuses swaps before game 1, during a game, stale or illegal", () => {
    const playing = series();
    expect(submitSideboard(playing, "p1", { game: 1, swaps: [] }, apply)).toMatchObject({
      ok: false,
      code: "not_allowed",
    });
    const state = end(playing, { winner: "p1" });
    expect(submitSideboard(state, "p1", { game: 3, swaps: [] }, apply)).toMatchObject({
      ok: false,
      code: "not_allowed",
    });
    expect(
      submitSideboard(state, "p1", { game: 2, swaps: [{ out: "x", in: "banned" }] }, apply),
    ).toEqual({ ok: false, code: "invalid_deck", message: "banned is banned" });
  });

  it("replaces an earlier submission until the next game starts", () => {
    let state = end(series(), { winner: "p1" });
    const swap = submitSideboard(state, "p1", { game: 2, swaps: [{ out: "a", in: "b" }] }, apply);
    if (!swap.ok) throw new Error(swap.message);
    const keep = submitSideboard(swap.series, "p1", { game: 2, swaps: [] }, apply);
    if (!keep.ok) throw new Error(keep.message);
    state = nextGame(keep.series);
    expect(state.lists.p1).toEqual(list("p1"));
  });

  it("shows each seat only its own list, and only the opponent's sideboard count", () => {
    let state = end(series(), { winner: "p1" });
    const sent = submitSideboard(
      state,
      "p2",
      { game: 2, swaps: [{ out: "p2 main", in: "p2 tech" }] },
      apply,
    );
    if (!sent.ok) throw new Error(sent.message);
    state = sent.series;
    const own = seriesView(state, "p2");
    const opponent = seriesView(state, "p1");
    const spectator = seriesView(state, null);
    expect(own.deck!.mainDeck).toEqual([{ name: "p2 tech", count: 1 }]);
    expect(opponent.sideboardCount).toEqual({ p1: 3, p2: 3 });
    expect(opponent.between!.ready).toEqual({ p1: false, p2: true });
    for (const view of [opponent, spectator]) {
      expect(JSON.stringify(view)).not.toMatch(/p2 (tech|side|main)/);
    }
    expect(spectator.deck).toBeUndefined();
  });

  it("keeps the list the swaps apply to, for an owner who already sent", () => {
    const state = end(series(), { winner: "p1" });
    expect(seriesView(state, "p2").previousDeck).toBeUndefined();
    const sent = submitSideboard(
      state,
      "p2",
      { game: 2, swaps: [{ out: "p2 main", in: "p2 tech" }] },
      apply,
    );
    if (!sent.ok) throw new Error(sent.message);
    expect(seriesView(sent.series, "p2").previousDeck).toEqual(list("p2"));
    expect(seriesView(sent.series, "p1").previousDeck).toBeUndefined();
    expect(seriesView(sent.series, null).previousDeck).toBeUndefined();
    expect(seriesView(nextGame(sent.series), "p2").previousDeck).toBeUndefined();
  });

  it("says how long is left when the caller passes its clock", () => {
    const state = end(series(), { winner: "p1" });
    const { deadlineAt } = seriesView(state, "p1").between!;
    expect(seriesView(state, "p1").between!.remainingMs).toBeUndefined();
    expect(seriesView(state, "p1", deadlineAt - 5_000).between!.remainingMs).toBe(5_000);
    expect(seriesView(state, "p1", deadlineAt + 5_000).between!.remainingMs).toBe(0);
  });

  it("lets a seat concede the whole series between games", () => {
    const state = concedeSeries(end(series(), { winner: "p1" }), "p1");
    expect(state).toMatchObject({ winner: "p2", endedBy: "concede", between: null });
    expect(concedeSeries(state, "p2")).toBe(state);
  });

  it("ends the series when the game is conceded together with it", () => {
    const state = end(requestSeriesConcede(series(), "p2"), { winner: "p1", reason: "concede" });
    expect(state).toMatchObject({ winner: "p1", endedBy: "concede" });
    expect(state.concedeRequest).toBeUndefined();
    expect(seriesWins(state)).toEqual({ p1: 1, p2: 0 });
  });

  it("ignores a series concede that did not end the game", () => {
    const state = end(requestSeriesConcede(series(), "p2"), { winner: "p2" });
    expect(seriesPhase(state)).toBe("between");
    expect(state.concedeRequest).toBeUndefined();
  });

  it("records each game result once", () => {
    const state = end(series(), { winner: "p1" });
    expect(end(state, { winner: "p2" })).toBe(state);
  });
});

describe("an abandoned series (#1487)", () => {
  const state = (...winners: (Seat | null | undefined)[]) =>
    ({
      winner: null,
      games: winners.map((winner, index) => ({
        matchId: `m${index + 1}`,
        result: winner === undefined ? null : { winner, firstPlayer: "p1" },
      })),
    }) as unknown as SeriesState;

  it("counts for whoever was ahead, on the last finished game", () => {
    expect(abandonedSeriesResult(state("p2", null, undefined))).toEqual({
      winner: "p2",
      matchId: "m2",
    });
  });

  it("counts for nobody when the games are level", () => {
    expect(abandonedSeriesResult(state("p1", "p2", undefined))).toBeNull();
    expect(abandonedSeriesResult(state(undefined))).toBeNull();
  });
});
