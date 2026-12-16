import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  defsOf,
  driveWith,
  dummy,
  finishCombat,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  resolveAll,
  setPool,
  settle,
  spellDef,
} from "./helpers";

const dragon = free("Elder Dragon");
const poro = free("Daring Poro");
const weak = dummy("weak-one", 5);
const strong = dummy("strong-one", 8);

describe("Elder Dragon: any damage kills; when played, choose up to one enemy unit at each location and deal 1", () => {
  it("is registered with anyDamageKills and the per-location choose step", () => {
    expect(CARD_SCRIPTS["Elder Dragon"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [{ affects: { player: "you" }, op: { kind: "anyDamageKills" } }],
    });
    expect(CARD_SCRIPTS["Elder Dragon"]!.abilities[1]).toMatchObject({
      kind: "triggered",
      effect: {
        steps: [
          { kind: "chooseEachLocation", count: { upTo: 1 }, bind: "enemies" },
          { kind: "deal", amount: 1 },
        ],
      },
    });
  });

  it("any amount of your damage is lethal to enemy units", () => {
    const ping = spellDef("ping-any", "Ping Any");
    const pingScript = {
      name: "Ping Any",
      abilities: [],
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy" },
            count: { exact: 1 },
            bind: "u",
          },
          { kind: "deal", target: { bound: "u" }, amount: 1 },
        ],
      },
    };
    const game = makeGame(
      {
        p1: { base: [dragon.id], hand: [ping.id] },
        p2: { base: [strong.id] },
      },
      defsOf(dragon, strong, ping),
      [pingScript],
    );
    const [target] = namedIn(game, "p2", "base", strong.id);
    game.play(ping.id);
    if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([target!]);
    resolveAll(game);
    expect(namedIn(game, "p2", "trash", strong.id)).toHaveLength(1);
  });

  it("asks once per location with an enemy unit and deals 1 to each chosen unit", () => {
    const extra = { ...weak, id: "weak-two" };
    const staged = makeGame(
      {
        p1: { hand: [dragon.id], mainDeck: Array<string>(5).fill(poro.id) },
        p2: { base: [weak.id, extra.id], mainDeck: Array<string>(5).fill(poro.id) },
      },
      defsOf(dragon, poro, weak, extra),
    );
    const [baseWeak] = namedIn(staged, "p2", "base", weak.id);
    const [fieldWeak] = namedIn(staged, "p2", "base", extra.id);
    placeAt(staged, 0, "p2", [fieldWeak!]);
    setPool(staged, 12);
    staged.play(dragon.id);
    settle(staged);
    expect(staged.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect(optionsOf(staged)).toContain(baseWeak);
    staged.decide([baseWeak!]);
    settle(staged);
    expect(staged.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect(optionsOf(staged)).toContain(fieldWeak);
    staged.decide([fieldWeak!]);
    resolveAll(staged);
    // Any amount of Elder Dragon's damage is lethal, so both units die in the Cleanup.
    expect(namedIn(staged, "p2", "trash", weak.id)).toHaveLength(1);
    expect(namedIn(staged, "p2", "trash", extra.id)).toHaveLength(1);
  });

  it("allows declining per location and skips locations without enemies", () => {
    const game = makeGame(
      {
        p1: { hand: [dragon.id], mainDeck: Array<string>(5).fill(poro.id) },
        p2: { base: [weak.id], mainDeck: Array<string>(5).fill(poro.id) },
      },
      defsOf(dragon, poro, weak),
    );
    const [enemy] = namedIn(game, "p2", "base", weak.id);
    setPool(game, 12);
    game.play(dragon.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    game.decide([]);
    driveWith(game, () => {
      throw new Error("Unexpected extra decision");
    });
    expect(game.state.cards[enemy!]!.damage).toBe(0);
  });

  it("offers only enemy units, never own units", () => {
    const game = makeGame(
      {
        p1: { hand: [dragon.id], base: [poro.id], mainDeck: Array<string>(5).fill(poro.id) },
        p2: { base: [weak.id], mainDeck: Array<string>(5).fill(poro.id) },
      },
      defsOf(dragon, poro, weak),
    );
    const [ally] = namedIn(game, "p1", "base", poro.id);
    const [enemy] = namedIn(game, "p2", "base", weak.id);
    setPool(game, 12);
    game.play(dragon.id);
    settle(game);
    expect(optionsOf(game)).toEqual([enemy]);
    expect(optionsOf(game)).not.toContain(ally);
    game.decide([enemy!]);
    resolveAll(game);
  });

  it("still kills during combat with any damage", () => {
    const game = makeGame(
      {
        p1: { base: [dragon.id] },
        p2: { base: [strong.id] },
      },
      defsOf(dragon, strong),
    );
    const [attacker] = namedIn(game, "p1", "base", dragon.id);
    const [defender] = namedIn(game, "p2", "base", strong.id);
    placeAt(game, 0, "p2", [defender!]);
    attack(game, [attacker!]);
    const focus = game.state.showdown?.focus;
    if (focus) game.apply({ type: "passFocus", seat: focus });
    const next = game.state.showdown?.focus;
    if (next) game.apply({ type: "passFocus", seat: next });
    finishCombat(game);
    // Elder Dragon deals 10 combat damage; any positive damage is lethal to the enemy.
    expect(namedIn(game, "p2", "trash", strong.id)).toHaveLength(1);
  });
});
