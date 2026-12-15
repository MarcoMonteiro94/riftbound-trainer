import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, hashState, keywordsOf, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const blitz = free("Blitzcrank - Impassive");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const rune = def("Calm Rune");
const defs = defsOf(blitz, sergeant, gust, rune);
const providers = DEFAULT_RULES.effectProviders;

function playToBattlefield(game: Game) {
  const field = game.state.battlefields[0]!.card;
  game.edit((draft) => {
    draft.battlefields[0]!.controller = "p1";
  });
  game.play(blitz.id, { location: { kind: "battlefield", id: field } });
  settle(game);
}

describe("Blitzcrank - Impassive: [Tank]. When you play me to a battlefield, you may move an enemy unit to here. When I hold, return me to my owner's hand.", () => {
  it("is registered with Tank and its two triggers", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Blitzcrank - Impassive")).toBe(true);
    expect(CARD_SCRIPTS["Blitzcrank - Impassive"]!.keywords).toEqual([{ id: "tank" }]);
    expect(CARD_SCRIPTS["Blitzcrank - Impassive"]!.abilities).toHaveLength(2);
  });

  it("does not trigger when played to the Base", () => {
    const game = makeGame({ p1: { hand: [blitz.id] }, p2: { base: [sergeant.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    game.play(blitz.id);
    resolveAll(game);
    expect(namedIn(game, "p2", "base", sergeant.id)).toEqual([enemy]);
    expect(game.state.pendingDecision).toBeNull();
  });

  it("asks whether to move an enemy unit to here and moves it on yes", () => {
    const game = makeGame({ p1: { hand: [blitz.id] }, p2: { base: [sergeant.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    playToBattlefield(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    game.decide(true);
    resolveAll(game);
    const unit = game.state.battlefields[0]!.units.find(
      (id) => game.state.cards[id]!.defId === blitz.id,
    ) as CardInstanceId;
    expect(game.state.battlefields[0]!.units).toContain(enemy);
    expect(game.state.cards[enemy!]!.controller).toBe("p2");
    expect(keywordsOf(game.state, game.defs, unit, providers)).toContainEqual({ id: "tank" });
  });

  it("does not move the enemy unit when the may is declined", () => {
    const game = makeGame({ p1: { hand: [blitz.id] }, p2: { base: [sergeant.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    playToBattlefield(game);
    game.decide(false);
    resolveAll(game);
    expect(namedIn(game, "p2", "base", sergeant.id)).toEqual([enemy]);
  });

  it("cannot choose an enemy unit already here", () => {
    const game = makeGame({ p1: { hand: [blitz.id] }, p2: { base: [sergeant.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
    });
    game.play(blitz.id, {
      location: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).toContain(enemy);
    expect(game.state.pendingDecision).toBeNull();
  });

  it("returns to its owner's hand when it holds a battlefield", () => {
    const game = makeGame(
      {
        p1: { base: [blitz.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", blitz.id);
    placeAt(game, 0, "p1", [unit!]);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", blitz.id)).toHaveLength(1);
    expect(game.state.battlefields[0]!.units).not.toContain(unit);
  });

  it("is rejected when played to a battlefield p1 does not control", () => {
    const game = makeGame({ p1: { hand: [blitz.id] } }, defs);
    const field = game.state.battlefields[0]!.card;
    expect(
      rejectionOf(() => game.play(blitz.id, { location: { kind: "battlefield", id: field } })).code,
    ).toBeDefined();
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = makeGame({ p1: { hand: [blitz.id] }, p2: { base: [sergeant.id] } }, defs);
      playToBattlefield(game);
      game.decide(true);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
