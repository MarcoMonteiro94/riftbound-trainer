// @vitest-environment jsdom
/**
 * Melhor de 3 contra o bot (#1498): o estado da série no navegador, sobre as
 * regras de `online/series.ts`, um controller por jogo.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashState, type IntentInput, type Seat } from "@/lib/sim/engine";
import { createMatchController, type MatchController } from "@/lib/sim/client";
import { createBotRunner } from "@/lib/sim/client/bot-runner";
import { practiceDeckList, practiceMatchSetup } from "@/lib/sim/client/practice-decks";
import {
  concedeLocalSeries,
  finishLocalGame,
  LOCAL_SERIES_KEY,
  localSeries,
  localSeriesMatch,
  newLocalSeries,
  nextLocalGame,
  readLocalSeries,
  reopenLocalGame,
  writeLocalSeries,
  type LocalSeriesRecord,
} from "@/lib/sim/client/local-series";
import { TOURNAMENT_DECKS, type DeckList } from "@/lib/sim/cards";

const TOURNAMENT = TOURNAMENT_DECKS.find((deck) => (deck.sideboard?.length ?? 0) > 0)!;
const DECKS = { p1: TOURNAMENT.id, p2: "garen" };
const SEED = 7;
const base = () => practiceMatchSetup(SEED, DECKS);

const start = (first?: Seat): LocalSeriesRecord =>
  newLocalSeries("key", "s1", {
    p1: practiceDeckList(DECKS.p1),
    p2: practiceDeckList(DECKS.p2),
    ...(first === undefined ? {} : {}),
  });

function controllerFor(record: LocalSeriesRecord, first?: Seat) {
  const match = localSeriesMatch(base(), record, { seed: SEED, first });
  return { match, controller: createMatchController({ ...match, viewer: "p1" }) };
}

/** Joga o setup do jogo até os dois terem escolhido o battlefield. */
function pickBattlefields(controller: MatchController): void {
  for (const seat of ["p1", "p2"] as const) {
    const pick = controller.legalIntents(seat).find((i) => i.type === "chooseBattlefield")!;
    expect(controller.dispatch(pick).ok).toBe(true);
  }
}

function concede(controller: MatchController, seat: Seat): void {
  expect(controller.dispatch({ type: "concede", seat } as IntentInput).ok).toBe(true);
}

/** Um jogo inteiro, o mais curto possível: battlefields e desistência de `loser`. */
function play(record: LocalSeriesRecord, loser: Seat) {
  const { match, controller } = controllerFor(record);
  pickBattlefields(controller);
  concede(controller, loser);
  const { intents, applied } = controller.exportHistory();
  return {
    match,
    controller,
    record: finishLocalGame(record, match.config, controller.getState(), {
      intents,
      applied,
      hash: hashState(controller.getState()),
    }),
  };
}

function nextGame(record: LocalSeriesRecord): LocalSeriesRecord {
  const next = nextLocalGame(record, { swaps: [] });
  if (!next.ok) throw new Error(next.message);
  return next.record;
}

beforeEach(() => window.localStorage.clear());

describe("practiceDeckList", () => {
  it("names a tournament deck with its sideboard and a starter without one", () => {
    const tournament = practiceDeckList(TOURNAMENT.id);
    expect(tournament.champion).toBe(TOURNAMENT.champion);
    expect(tournament.sideboard).toEqual(TOURNAMENT.sideboard);
    expect(practiceDeckList("garen").sideboard ?? []).toEqual([]);
  });

  it("uses a saved deck's named list", () => {
    const source: DeckList = practiceDeckList(TOURNAMENT.id);
    const saved = {
      id: "mine",
      name: "Mine",
      list: base().config.players.p1,
      defs: base().defs,
      unscriptedCount: 0,
      source,
    };
    expect(practiceDeckList("mine", [saved])).toEqual(source);
  });
});

describe("local series", () => {
  it("plays game 1 with the same seed and decks as a single game, with the setup steps", () => {
    const match = localSeriesMatch(base(), start(), { seed: SEED });
    expect(match.config.seed).toBe(SEED);
    expect(match.config.setup).toBe("interactive");
    expect(match.config.players).toEqual(base().config.players);
    expect(match.config.firstPlayer).toBeUndefined();
    expect(localSeries(start()).games.map((game) => game.matchId)).toEqual(["s1-g1"]);
  });

  it("keeps the chosen First Player in game 1 only", () => {
    expect(localSeriesMatch(base(), start(), { seed: SEED, first: "p2" }).config.firstPlayer).toBe(
      "p2",
    );
    const two = nextGame(play(start(), "p1").record);
    const config = localSeriesMatch(base(), two, { seed: SEED, first: "p2" }).config;
    expect(config.firstPlayer).toBeUndefined();
    expect(config.turnOrderChooser).toBe("p1");
  });

  it("goes between games with the winner's point, then drops the used battlefields", () => {
    const one = play(start(), "p1");
    const series = localSeries(one.record);
    expect(series.between?.sideboarding).toBe(true);
    expect(series.games[0]!.result?.winner).toBe("p2");
    expect(series.used.p1).toHaveLength(1);
    expect(series.used.p2).toHaveLength(1);

    const two = nextGame(one.record);
    const match = localSeriesMatch(base(), two, { seed: SEED });
    expect(match.config.seed).not.toBe(SEED);
    expect(match.config.removedBattlefields).toEqual(series.used);
    // The loser of the last game chooses the turn order (407.4).
    expect(match.config.turnOrderChooser).toBe("p1");
    const controller = createMatchController({ ...match, viewer: "p1" });
    expect(
      controller.legalIntents("p1").filter((i) => i.type === "chooseBattlefield"),
    ).toHaveLength(2);
    // The same record gives the same game after a reload.
    expect(localSeriesMatch(base(), two, { seed: SEED }).config).toEqual(match.config);
  });

  it("lets the bot choose the turn order when it lost the last game", async () => {
    const { match, controller } = controllerFor(nextGame(play(start(), "p2").record));
    expect(match.config.turnOrderChooser).toBe("p2");
    const bot = createBotRunner("facil", { defs: controller.defs, pool: controller.pool });
    const detach = controller.attachBot("p2", bot, { botSeed: match.config.seed });
    const pick = controller.legalIntents("p1").find((i) => i.type === "chooseBattlefield")!;
    expect(controller.dispatch(pick).ok).toBe(true);
    await vi.waitFor(() =>
      expect(controller.exportHistory().intents).toContainEqual(
        expect.objectContaining({ type: "chooseTurnOrder", seat: "p2" }),
      ),
    );
    detach();
    bot.dispose();
  });

  it("applies the player's swaps to the next game and leaves the bot's deck alone", () => {
    const list = practiceDeckList(TOURNAMENT.id);
    const out = list.mainDeck[0]!.name;
    const into = list.sideboard!.find((entry) => entry.name !== out)!.name;
    const next = nextLocalGame(play(start(), "p1").record, { swaps: [{ out, in: into }] });
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    const match = localSeriesMatch(base(), next.record, { seed: SEED });
    const names = match.config.players.p1.mainDeck.map((id) => match.defs[id]!.name);
    const count = (name: string, cards: readonly string[]) =>
      cards.filter((card) => card === name).length;
    const before = base().config.players.p1.mainDeck.map((id) => base().defs[id]!.name);
    expect(count(into, names)).toBe(count(into, before) + 1);
    expect(count(out, names)).toBe(count(out, before) - 1);
    expect(match.config.players.p2).toEqual(base().config.players.p2);
    expect(() => createMatchController({ ...match, viewer: "p1" })).not.toThrow();
  });

  it("refuses an illegal swap and stays between games", () => {
    const { record } = play(start(), "p1");
    const next = nextLocalGame(record, { swaps: [{ out: "No such card", in: "Nope" }] });
    expect(next.ok).toBe(false);
  });

  it("ends at two wins", () => {
    const two = play(nextGame(play(start(), "p2").record), "p2");
    expect(localSeries(two.record).winner).toBe("p1");
    expect(localSeries(two.record).endedBy).toBe("games");
    expect(nextLocalGame(two.record, { swaps: [] }).ok).toBe(false);
  });

  it("takes the result back when the game is undone, and only that game", () => {
    const one = play(start(), "p1");
    const open = reopenLocalGame(one.record);
    expect(localSeries(open).games[0]!.result).toBeNull();
    expect(localSeries(open).used.p1).toEqual([]);
    expect(open.ended).toBeNull();
  });

  it("does not record a finished game twice", () => {
    const one = play(start(), "p1");
    const again = finishLocalGame(
      one.record,
      one.match.config,
      one.controller.getState(),
      one.record.ended!.log,
    );
    expect(again).toBe(one.record);
  });

  it("concedes the whole series during a game: the game's concede ends it", () => {
    const record = concedeLocalSeries(start(), "p1");
    const over = play(record, "p1").record;
    expect(localSeries(over)).toMatchObject({ winner: "p2", endedBy: "concede" });
  });

  it("concedes the whole series between games", () => {
    const over = concedeLocalSeries(play(start(), "p2").record, "p1");
    expect(localSeries(over)).toMatchObject({ winner: "p2", endedBy: "concede" });
  });

  it("survives storage, and ignores what it cannot read", () => {
    const { record } = play(start(), "p1");
    writeLocalSeries(record);
    expect(readLocalSeries("key")).toEqual(record);
    expect(readLocalSeries("other")).toBeNull();
    window.localStorage.setItem(LOCAL_SERIES_KEY, '{"v":1,"key":"key"}');
    expect(readLocalSeries("key")).toBeNull();
    window.localStorage.setItem(LOCAL_SERIES_KEY, "not json");
    expect(readLocalSeries("key")).toBeNull();
  });
});
