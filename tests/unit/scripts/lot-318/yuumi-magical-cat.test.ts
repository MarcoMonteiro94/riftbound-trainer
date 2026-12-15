import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  getMight,
  hashState,
  keywordsOf,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  resolveAll,
  type Game,
} from "./helpers";

const yuumi = free("Yuumi - Magical Cat");
const ally = free("Vanguard Sergeant");
const ally2 = free("Daring Poro");
const enemy = free("Vanguard Sergeant");
const defs = defsOf(yuumi, ally, ally2, enemy);
const providers = DEFAULT_RULES.effectProviders;

const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);
const keywordsOfUnit = (game: Game, id: CardInstanceId) =>
  keywordsOf(game.state, game.defs, id, providers);

function attackWith(setup: { alliesAtBase?: boolean } = {}) {
  const game = makeGame(
    { p1: { base: [yuumi.id, ally.id, ally2.id] }, p2: { base: [enemy.id] } },
    defs,
  );
  const [cat] = namedIn(game, "p1", "base", yuumi.id);
  const [friend, friend2] = namedIn(game, "p1", "base", ally.id).concat(
    namedIn(game, "p1", "base", ally2.id),
  ) as [CardInstanceId, CardInstanceId];
  const [foe] = namedIn(game, "p2", "base", enemy.id);
  placeAt(game, 0, "p2", [foe!]);
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: setup.alliesAtBase ? [cat!] : [cat!, friend, friend2],
    destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
  });
  return { game, cat: cat!, friend, friend2, foe: foe! };
}

describe("Yuumi - Magical Cat: When I attack or defend, give one of your other units here +3 Might and [Tank] this turn.", () => {
  it("is registered with attack and defend triggers", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Yuumi - Magical Cat")).toBe(true);
    expect(CARD_SCRIPTS["Yuumi - Magical Cat"]!.abilities).toMatchObject([
      { kind: "triggered", trigger: { event: "combatStarted", role: "attacker" } },
      { kind: "triggered", trigger: { event: "combatStarted", role: "defender" } },
    ]);
  });

  it("offers only other friendly units here when attacking, and buffs the chosen one", () => {
    const { game, cat, friend, friend2, foe } = attackWith();
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([friend, friend2].sort());
    expect(optionsOf(game)).not.toContain(cat);
    expect(optionsOf(game)).not.toContain(foe);
    const before = mightOf(game, friend);
    const before2 = mightOf(game, friend2);
    game.decide([friend]);
    resolveAll(game);
    expect(mightOf(game, friend)).toBe(before + 3);
    expect(keywordsOfUnit(game, friend).some(({ id }) => id === "tank")).toBe(true);
    expect(mightOf(game, friend2)).toBe(before2);
    expect(mightOf(game, cat)).toBe(1);
    expect(mightOf(game, foe)).toBe(4);
  });

  it("does nothing when there is no other friendly unit here", () => {
    const { game, cat } = attackWith({ alliesAtBase: true });
    resolveAll(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.chain.items).toHaveLength(0);
    expect(mightOf(game, cat)).toBe(1);
  });

  it("triggers when defending and buffs another friendly unit here", () => {
    const game = makeGame(
      { p1: { base: [yuumi.id, ally.id, ally2.id] }, p2: { base: [enemy.id] } },
      defs,
    );
    const [cat] = namedIn(game, "p1", "base", yuumi.id);
    const [friend] = namedIn(game, "p1", "base", ally.id);
    const [friend2] = namedIn(game, "p1", "base", ally2.id);
    const [attacker] = namedIn(game, "p2", "base", enemy.id);
    placeAt(game, 0, "p1", [cat!, friend!, friend2!]);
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
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([friend, friend2].sort());
    const before = mightOf(game, friend!);
    const before2 = mightOf(game, friend2!);
    game.decide([friend!]);
    resolveAll(game);
    expect(mightOf(game, friend!)).toBe(before + 3);
    expect(keywordsOfUnit(game, friend!).some(({ id }) => id === "tank")).toBe(true);
    expect(mightOf(game, friend2!)).toBe(before2);
    expect(mightOf(game, cat!)).toBe(1);
  });

  it("replays deterministically", () => {
    const run = () => {
      const { game, friend } = attackWith();
      game.decide([friend]);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
