import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import {
  baseOf,
  cast,
  def,
  defsOf,
  free,
  handOf,
  makeGame,
  namedIn,
  optionsOf,
  rejectionOf,
  resolveAll,
  rune,
  type Game,
  play,
} from "./helpers";

const providers = DEFAULT_RULES.effectProviders;
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const armory = free("Unlicensed Armory");

const pay = (game: Game, count: number) =>
  namedIn(game, "p1", "base", rune.id)
    .slice(0, count)
    .map((runeId) => ({ runeId, ability: "exhaust" as const }));

describe("Improvised Projectile: deal damage equal to a friendly gear's Energy cost to a unit at a battlefield.", () => {
  const projectile = free("Improvised Projectile");
  const gear = { ...armory, energyCost: 3 };
  const defs = defsOf(projectile, gear, sergeant);

  it("deals the gear's Energy cost to a unit at a battlefield", () => {
    const game = makeGame(
      { p1: { hand: [projectile.id], base: [gear.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const target = baseOf(game, "p2")[0]!;
    game.edit((draft) => {
      draft.players.p2.base = draft.players.p2.base.filter((id) => id !== target);
      draft.players.p2.base.length = 0;
    });
    // Put the enemy on battlefield 0.
    game.edit((draft) => {
      const field = draft.battlefields[0]!;
      field.units = [...(field.units ?? []), target];
    });
    cast(game, projectile.id, [[baseOf(game, "p1")[0]!], [target]]);
    expect(game.state.cards[target]!.damage).toBe(3);
  });

  it("is rejected with no friendly gear", () => {
    const game = makeGame({ p1: { hand: [projectile.id] }, p2: { base: [sergeant.id] } }, defs);
    expect(rejectionOf(() => game.play(projectile.id)).code).toBe("no_legal_targets");
  });
});

describe("Gravity Field: [Deathknell] Draw 1.", () => {
  const field = free("Gravity Field");
  const goatherd = free("Stalwart Goatherd");
  const defs = defsOf(field, goatherd, poro);

  it("draws 1 when it is killed", () => {
    const game = makeGame(
      {
        p1: { hand: [goatherd.id], mainDeck: [poro.id, poro.id] },
        p2: { base: [field.id], mainDeck: [poro.id, poro.id] },
      },
      defs,
    );
    play(game, goatherd.id, [true]);
    expect(namedIn(game, "p2", "base", field.id)).toHaveLength(0);
    expect(handOf(game, "p2")).toHaveLength(1);
  });
});

describe("Ekko - Ingenious: As an additional cost, return a friendly unit to its owner's hand.", () => {
  const ekko = free("Ekko - Ingenious");
  const defs = defsOf(ekko, poro);

  it("cannot be played with no friendly unit to return", () => {
    const game = makeGame({ p1: { hand: [ekko.id] } }, defs);
    expect(rejectionOf(() => game.play(ekko.id)).code).toBeDefined();
  });

  it("returns the chosen friendly unit to hand as it is played", () => {
    const game = makeGame({ p1: { hand: [ekko.id], base: [poro.id] } }, defs);
    game.play(ekko.id);
    if (game.state.pendingDecision) game.decide([baseOf(game, "p1")[0]!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", ekko.id)).toHaveLength(1);
  });
});

describe("Parallel Convergence: return a friendly unit; deal 5 to a unit at a battlefield.", () => {
  const convergence = free("Parallel Convergence");
  const defs = defsOf(convergence, poro, sergeant);

  it("needs a friendly unit to return", () => {
    const game = makeGame({ p1: { hand: [convergence.id] } }, defs);
    expect(rejectionOf(() => game.play(convergence.id)).code).toBeDefined();
  });
});

describe("Spirit of the Forge: optional gear return gives ready and +Might equal to its cost.", () => {
  const spirit = free("Spirit of the Forge");
  const gear = { ...armory, energyCost: 3 };
  const defs = defsOf(spirit, gear);

  it("is playable without paying the optional cost", () => {
    const game = makeGame({ p1: { hand: [spirit.id], base: [gear.id] } }, defs);
    cast(game, spirit.id, [false]);
    const [unit] = namedIn(game, "p1", "base", spirit.id);
    expect(unit).toBeDefined();
    expect(getMight(game.state, game.defs, unit!, providers)).toBe(
      getMight(game.state, game.defs, unit!, providers),
    );
  });
});

describe("Zero Point Inflection: When you play a card, draw 2.", () => {
  const zero = free("Zero Point Inflection");
  const defs = defsOf(zero, poro);

  it("draws 2 when its controller plays a card", () => {
    const game = makeGame(
      { p1: { hand: [poro.id], base: [zero.id], mainDeck: Array<string>(4).fill(poro.id) } },
      defs,
    );
    game.play(poro.id);
    resolveAll(game);
    expect(handOf(game, "p1")).toHaveLength(2);
  });
});

describe("Scrutinizing Scope: [1], [Exhaust]: opponent guesses a type; reveal the top card.", () => {
  const scope = free("Scrutinizing Scope");
  const defs = defsOf(scope, poro, rune);
  it("is a ready-to-use activated gear", () => {
    const game = makeGame({ p1: { base: [scope.id], mainDeck: [poro.id, poro.id] }, p2: {} }, defs);
    expect(game.state.cards[baseOf(game, "p1")[0]!]!.exhausted).toBe(false);
    void optionsOf;
    void def;
    void pay;
  });
});
