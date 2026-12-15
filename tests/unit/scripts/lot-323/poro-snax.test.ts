import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  calmRune,
  defsOf,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const snax = free("Poro Snax");
const gust = free("Gust");
const defs = defsOf(snax, gust, calmRune);

function activate(game: Game, gear: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: gear,
    abilityId: "killSelfDraw",
  });
}

describe("Poro Snax: When you play this, draw 1. :rb_energy_1::rb_rune_calm:, :rb_exhaust:, Kill this: Draw 1.", () => {
  it("is registered with the play draw and the activated killSelf draw", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Poro Snax")).toBe(true);
    expect(CARD_SCRIPTS["Poro Snax"]!.abilities).toMatchObject([
      {
        kind: "triggered",
        trigger: { event: "cardPlayed", filter: { self: true } },
        effect: { kind: "draw", amount: 1 },
      },
      {
        kind: "activated",
        cost: { energy: 1, power: ["calm"], exhaustSelf: true, killSelf: true },
        effect: { kind: "draw", amount: 1 },
      },
    ]);
  });

  it("draws 1 when played", () => {
    const game = makeGame(
      { p1: { hand: [snax.id], mainDeck: Array<string>(5).fill(gust.id) } },
      defs,
    );
    game.play(snax.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", snax.id)).toHaveLength(1);
  });

  it("pays 1 Energy, Calm power, exhaust and kill this to draw 1", () => {
    const game = makeGame(
      {
        p1: {
          base: [snax.id],
          mainDeck: Array<string>(5).fill(gust.id),
        },
      },
      defs,
    );
    const [gear] = namedIn(game, "p1", "base", snax.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.calm = 1;
    });
    activate(game, gear!);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", snax.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "trash", snax.id)).toHaveLength(1);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.calm).toBe(0);
  });

  it("rejects without the Energy or Calm power", () => {
    const game = makeGame({ p1: { base: [snax.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", snax.id);
    expect(rejectionOf(() => activate(game, gear!)).code).toBe("cannot_pay_cost");
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
    });
    expect(rejectionOf(() => activate(game, gear!)).code).toBe("cannot_pay_cost");
    game.edit((draft) => {
      draft.runePools.p1.energy = 0;
      draft.runePools.p1.power.calm = 1;
    });
    expect(rejectionOf(() => activate(game, gear!)).code).toBe("cannot_pay_cost");
  });
});
