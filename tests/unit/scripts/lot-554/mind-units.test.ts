import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  baseOf,
  cast,
  conquerWith,
  def,
  defsOf,
  free,
  handOf,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  rune,
  settle,
  type Game,
} from "../lot-319/helpers";

const providers = DEFAULT_RULES.effectProviders;

/** Exhausts `count` of p1's ready Fury runes to pay Energy. */
const pay = (game: Game, count: number) =>
  namedIn(game, "p1", "base", rune.id)
    .slice(0, count)
    .map((runeId) => ({ runeId, ability: "exhaust" as const }));
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");

describe("Industrious Mechsmith: When you play me, play a 3 Might Mech token here.", () => {
  const smith = free("Industrious Mechsmith");
  const defs = defsOf(smith, sergeant);

  it("puts a Mech token next to it", () => {
    const game = makeGame({ p1: { hand: [smith.id] } }, defs);
    cast(game, smith.id);
    const [token] = namedIn(game, "p1", "base", "token:Mech");
    expect(token).toBeDefined();
    expect(getMight(game.state, game.defs, token!, providers)).toBe(3);
  });
});

describe("Fanfare: The next three times you play a unit this turn, draw 1.", () => {
  const fanfare = free("Fanfare");
  const defs = defsOf(fanfare, sergeant, poro);

  it("draws on each of the next three unit plays, and not on the fourth", () => {
    const game = makeGame(
      {
        p1: {
          hand: [fanfare.id, poro.id, poro.id, poro.id, poro.id],
          mainDeck: Array<string>(6).fill(poro.id),
        },
      },
      defs,
    );
    cast(game, fanfare.id);
    const sizes: number[] = [];
    for (let i = 0; i < 4; i++) {
      game.play(poro.id);
      resolveAll(game);
      sizes.push(handOf(game, "p1").length);
    }
    // Each play spends 1 card and the first three draw 1 back.
    expect(sizes).toEqual([4, 4, 4, 3]);
  });

  it("ignores the plays of a later turn", () => {
    const game = makeGame(
      {
        p1: { hand: [fanfare.id, poro.id], mainDeck: Array<string>(4).fill(poro.id) },
        p2: { mainDeck: Array<string>(4).fill(poro.id) },
      },
      defs,
    );
    cast(game, fanfare.id);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    const before = handOf(game, "p1").length;
    game.play(poro.id);
    resolveAll(game);
    expect(handOf(game, "p1").length).toBe(before - 1);
  });
});

describe("Hold 'Em: costs 2 less after a unit or gear was played to a battlefield.", () => {
  const holdEm = { ...def("Hold 'Em"), powerCost: [] };
  const defs = defsOf(holdEm, sergeant, rune);

  it("costs 3 Energy normally and 1 after playing a unit to a battlefield", () => {
    const stage = (played: boolean) => {
      const game = makeGame(
        { p1: { hand: [holdEm.id], base: [sergeant.id], runes: [rune.id, rune.id] }, p2: {} },
        defs,
      );
      if (played) {
        const [unit] = baseOf(game, "p1");
        placeAt(game, 0, "p1", [unit!]);
        game.edit((draft) => {
          draft.finalizedThisTurn.p1.push(unit!);
        });
      }
      return game;
    };
    const without = stage(false);
    expect(
      rejectionOf(() => without.play(holdEm.id, { payWith: pay(without, 2) })).message,
    ).toMatch(/Needs 3 Energy/);
    const game = stage(true);
    game.play(holdEm.id, { payWith: pay(game, 1) });
    resolveAll(game);
    expect(game.state.players.p1.trash).toHaveLength(1);
  });
});

describe("Stalwart Goatherd: When you play me, you may kill a gear with Energy cost 4 or less.", () => {
  const goatherd = free("Stalwart Goatherd");
  const gear = free("Unlicensed Armory");
  const defs = defsOf(goatherd, gear);

  it("asks for the optional kill when a cheap gear is on the board", () => {
    const game = makeGame({ p1: { hand: [goatherd.id] }, p2: { base: [gear.id] } }, defs);
    game.play(goatherd.id);
    settle(game);
    expect(game.state.pendingDecision).not.toBeNull();
    answer(game, false);
    resolveAll(game);
    expect(namedIn(game, "p2", "base", gear.id)).toHaveLength(1);
  });
});

describe("Bloodscent Swarm: costs 2 less per battlefield conquered this turn.", () => {
  const swarm = { ...def("Bloodscent Swarm"), powerCost: [] };
  const defs = defsOf(swarm, sergeant, rune);
  const stage = () =>
    makeGame(
      {
        p1: {
          hand: [swarm.id],
          base: [sergeant.id],
          runes: Array<string>(6).fill(rune.id),
        },
      },
      defs,
    );

  it("cannot be afforded with 6 Energy before any conquest", () => {
    const game = stage();
    expect(rejectionOf(() => game.play(swarm.id, { payWith: pay(game, 6) })).message).toMatch(
      /Needs 8 Energy/,
    );
  });

  it("costs 6 after conquering one battlefield", () => {
    const game = stage();
    conquerWith(game, [baseOf(game, "p1")[0]!]);
    settle(game);
    game.play(swarm.id, { payWith: pay(game, 6) });
    resolveAll(game);
    expect(namedIn(game, "p1", "base", swarm.id)).toHaveLength(1);
  });
});

describe("registered scripts that need engine support", () => {
  it.each([
    "Riptide Mage",
    "Kai'Sa - Rebel",
    "Seraphine - Inspiring",
    "Clanging Sentry",
    "Orianna - Mechanical Marvel",
  ])("%s is scripted", (name) => {
    expect(Object.hasOwn(CARD_SCRIPTS, name)).toBe(true);
  });
});
