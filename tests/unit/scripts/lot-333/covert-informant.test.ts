import { describe, expect, it } from "vitest";
import { legalIntents } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  field,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const informant = free("Covert Informant");
const gust = free("Gust");
const defs = defsOf(informant, gust);

function activate(game: Game, sourceId: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId,
    abilityId: "kw:empower:0",
  });
}

function empower(game: Game, sourceId: string) {
  const intent = legalIntents(game.state, "p1", game.defs).find(
    (candidate) =>
      candidate.type === "activateAbility" &&
      candidate.sourceId === sourceId &&
      candidate.abilityId === "kw:empower:0",
  );
  expect(intent).toBeDefined();
  return game.apply(intent!);
}

function move(game: Game) {
  const [unit] = namedIn(game, "p1", "base", informant.id);
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [unit!],
    destination: { kind: "battlefield", id: field(game, 0).card },
  });
  settle(game);
  resolveAll(game);
  return unit!;
}

describe("Covert Informant: [Empower] [3]. [Empowered][>] When I move, draw 1.", () => {
  it("is registered with Empower [3] and the Empowered move trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Covert Informant")).toBe(true);
    expect(CARD_SCRIPTS["Covert Informant"]!.keywords).toMatchObject([
      { id: "empower", value: { energy: 3 } },
      { id: "empowered" },
    ]);
  });

  it("does not draw when it moves while not Empowered", () => {
    const game = makeGame(
      {
        p1: { base: [informant.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    move(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
  });

  it("draws 1 when it moves while Empowered", () => {
    const game = makeGame(
      {
        p1: { base: [informant.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", informant.id);
    game.edit((draft) => void (draft.runePools.p1.energy = 3));
    empower(game, unit!);
    resolveAll(game);
    expect(game.state.cards[unit!]!.empowered).toBe(true);
    move(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "hand", gust.id)).toHaveLength(0);
  });

  it("cannot be Empowered without 3 Energy", () => {
    const game = makeGame({ p1: { base: [informant.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", informant.id);
    game.edit((draft) => void (draft.runePools.p1.energy = 2));
    expect(rejectionOf(() => activate(game, unit!)).code).toBe("cannot_pay_cost");
  });
});
