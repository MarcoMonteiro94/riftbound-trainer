import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, keywordsOf, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  opponentsTurn,
  placeAt,
  rejectionOf,
  resolveAll,
  settle,
  toBattlefield,
  type Game,
} from "./helpers";

const ahri = free("Ahri - Inquisitive");
const blastcone = free("Blastcone Fae");
const orb = free("Orb of Regret");
const smoke = free("Smoke Screen");
const stupefy = free("Stupefy");
const watcher = free("Thousand-Tailed Watcher");
const sergeant = free("Vanguard Sergeant");
const cithria = def("Cithria of Cloudfield"); // Might 1
const gust = free("Gust");
const rune = def("Calm Rune");
const defs = defsOf(ahri, blastcone, orb, smoke, stupefy, watcher, sergeant, cithria, gust, rune);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);

describe("Ahri - Inquisitive: When I attack or defend, give an enemy unit here -2 Might this turn, to a minimum of 1 Might.", () => {
  it("is registered", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Ahri - Inquisitive")).toBe(true);
  });

  it("gives an enemy unit here -2 Might, to a minimum of 1, when it attacks", () => {
    const game = makeGame(
      { p1: { base: [ahri.id] }, p2: { base: [sergeant.id, cithria.id] } },
      defs,
    );
    const [mine] = namedIn(game, "p1", "base", ahri.id);
    const [strong] = namedIn(game, "p2", "base", sergeant.id);
    const [weak] = namedIn(game, "p2", "base", cithria.id);
    placeAt(game, 0, "p2", [strong!, weak!]);
    attack(game, [mine!]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    game.decide([strong!]);
    resolveAll(game);
    expect(mightOf(game, strong!)).toBe(2);
    expect(mightOf(game, weak!)).toBe(1);

    const weakGame = makeGame({ p1: { base: [ahri.id] }, p2: { base: [cithria.id] } }, defs);
    const [weakMine] = namedIn(weakGame, "p1", "base", ahri.id);
    const [weakEnemy] = namedIn(weakGame, "p2", "base", cithria.id);
    placeAt(weakGame, 0, "p2", [weakEnemy!]);
    attack(weakGame, [weakMine!]);
    settle(weakGame);
    if (weakGame.state.pendingDecision) weakGame.decide([weakEnemy!]);
    resolveAll(weakGame);
    expect(mightOf(weakGame, weakEnemy!)).toBe(1);
  });

  it("also triggers when it defends in Combat", () => {
    const game = makeGame({ p1: { base: [ahri.id] }, p2: { base: [sergeant.id] } }, defs);
    const [home] = namedIn(game, "p1", "base", ahri.id);
    const [attacker] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p1", [home!]);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    game.apply({
      type: "standardMove",
      seat: "p2",
      unitIds: [attacker!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    resolveAll(game);
    expect(mightOf(game, attacker!)).toBe(2);
  });
});

describe("Blastcone Fae: [Hidden]. When you play me, give a unit -2 Might this turn, to a minimum of 1 Might.", () => {
  it("is registered with Hidden", () => {
    expect(CARD_SCRIPTS["Blastcone Fae"]!.keywords).toEqual([{ id: "hidden" }]);
  });

  it("gives -2 Might, to a minimum of 1, to the chosen unit", () => {
    const game = makeGame(
      { p1: { hand: [blastcone.id] }, p2: { base: [sergeant.id, cithria.id] } },
      defs,
    );
    const [strong] = namedIn(game, "p2", "base", sergeant.id);
    const [weak] = namedIn(game, "p2", "base", cithria.id);
    game.play(blastcone.id);
    game.decide([strong!]);
    resolveAll(game);
    expect(mightOf(game, strong!)).toBe(2);
    expect(mightOf(game, weak!)).toBe(1);

    const weakGame = makeGame({ p1: { hand: [blastcone.id] }, p2: { base: [cithria.id] } }, defs);
    const [only] = namedIn(weakGame, "p2", "base", cithria.id);
    weakGame.play(blastcone.id);
    weakGame.decide([only!]);
    resolveAll(weakGame);
    expect(mightOf(weakGame, only!)).toBe(1);
  });
});

describe("Orb of Regret: :rb_exhaust:: Give a unit -1 Might this turn, to a minimum of 1 Might.", () => {
  it("exhausts itself and gives -1 Might, to a minimum of 1", () => {
    const game = makeGame(
      { p1: { base: [orb.id] }, p2: { base: [sergeant.id, cithria.id] } },
      defs,
    );
    const [gear] = namedIn(game, "p1", "base", orb.id);
    const [strong] = namedIn(game, "p2", "base", sergeant.id);
    const [weak] = namedIn(game, "p2", "base", cithria.id);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "giveMightMin",
    });
    if (game.state.pendingDecision) game.decide([strong!]);
    resolveAll(game);
    expect(game.state.cards[gear!]!.exhausted).toBe(true);
    expect(mightOf(game, strong!)).toBe(3);
    expect(mightOf(game, weak!)).toBe(1);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: gear!,
          abilityId: "giveMightMin",
        }),
      ).code,
    ).toBe("card_exhausted");
  });
});

describe("Smoke Screen: [Reaction]. Give a unit -4 Might this turn, to a minimum of 1 Might.", () => {
  it("is a Reaction and lowers Might to a minimum of 1", () => {
    const game = makeGame(
      { p1: { hand: [smoke.id] }, p2: { base: [sergeant.id, cithria.id] } },
      defs,
    );
    const [strong] = namedIn(game, "p2", "base", sergeant.id);
    const [weak] = namedIn(game, "p2", "base", cithria.id);
    opponentsTurn(game);
    game.play(smoke.id);
    game.decide([strong!]);
    resolveAll(game);
    expect(mightOf(game, strong!)).toBe(1);
    expect(mightOf(game, weak!)).toBe(1);
  });
});

describe("Stupefy: [Reaction]. Give a unit -1 Might this turn, to a minimum of 1 Might. Draw 1.", () => {
  it("lowers Might to a minimum of 1 and draws 1", () => {
    const game = makeGame(
      {
        p1: { hand: [stupefy.id], mainDeck: [gust.id, gust.id, gust.id] },
        p2: { base: [sergeant.id, cithria.id] },
      },
      defs,
    );
    const [strong] = namedIn(game, "p2", "base", sergeant.id);
    const [weak] = namedIn(game, "p2", "base", cithria.id);
    opponentsTurn(game);
    game.play(stupefy.id);
    game.decide([strong!]);
    resolveAll(game);
    expect(mightOf(game, strong!)).toBe(3);
    expect(mightOf(game, weak!)).toBe(1);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });
});

describe("Thousand-Tailed Watcher: [Accelerate]. When you play me, give enemy units -3 Might this turn, to a minimum of 1 Might.", () => {
  it("is registered with Accelerate", () => {
    expect(CARD_SCRIPTS["Thousand-Tailed Watcher"]!.keywords).toEqual([{ id: "accelerate" }]);
  });

  it("lowers all enemy units to a minimum of 1", () => {
    const game = makeGame(
      { p1: { hand: [watcher.id] }, p2: { base: [sergeant.id, cithria.id, sergeant.id] } },
      defs,
    );
    const [strong, away] = namedIn(game, "p2", "base", sergeant.id);
    const [weak] = namedIn(game, "p2", "base", cithria.id);
    toBattlefield(game, away!, 1);
    game.play(watcher.id);
    resolveAll(game);
    expect(mightOf(game, strong!)).toBe(1);
    expect(mightOf(game, weak!)).toBe(1);
    expect(mightOf(game, away!)).toBe(1);
    const played = game.state.players.p1.base.find(
      (id) => game.state.cards[id]!.defId === watcher.id,
    )!;
    expect(keywordsOf(game.state, game.defs, played, providers)).toContainEqual({
      id: "accelerate",
    });
  });
});
