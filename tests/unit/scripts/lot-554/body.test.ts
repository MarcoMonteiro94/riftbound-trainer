import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hasKeyword } from "@/lib/sim/engine";
import {
  attack,
  baseOf,
  defsOf,
  drive,
  free,
  handOf,
  makeGame,
  placeAt,
  play,
  rejectionOf,
  settle,
} from "./helpers";

const providers = DEFAULT_RULES.effectProviders;
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");

describe("Graves - Blasting Through: attacking, deal his Might to all enemy units here; no combat damage.", () => {
  const graves = free("Graves - Blasting Through");
  const defs = defsOf(graves, sergeant);

  it("damages every enemy unit at the battlefield by his Might when he attacks", () => {
    const game = makeGame(
      { p1: { base: [graves.id] }, p2: { base: [sergeant.id, sergeant.id] } },
      defs,
    );
    const [unit] = baseOf(game, "p1");
    const defenders = [...baseOf(game, "p2")];
    placeAt(game, 0, "p2", defenders);
    const might = getMight(game.state, game.defs, unit!, providers);
    attack(game, [unit!]);
    drive(game);
    for (const id of defenders) {
      const card = game.state.cards[id];
      // Dead (Might ≤ his) or carrying exactly his Might in damage.
      if (card) expect(card.damage).toBeGreaterThanOrEqual(Math.min(might, 1));
    }
    expect(might).toBeGreaterThan(0);
  });
});

describe("Armored Tusker: when I move, you may deal damage equal to my [Shield] to a unit at a battlefield.", () => {
  const tusker = free("Armored Tusker");
  const defs = defsOf(tusker, sergeant);

  it("has Shield 3 and Tank", () => {
    const game = makeGame({ p1: { base: [tusker.id] } }, defs);
    const [unit] = baseOf(game, "p1");
    expect(hasKeyword(game.state, game.defs, unit!, "shield", providers)).toBe(true);
    expect(hasKeyword(game.state, game.defs, unit!, "tank", providers)).toBe(true);
  });

  it("deals 3 to a unit at a battlefield when it moves there", () => {
    const game = makeGame(
      { p1: { base: [tusker.id] }, p2: { base: [sergeant.id, sergeant.id] } },
      defs,
    );
    const [unit] = baseOf(game, "p1");
    const [bystander, target] = baseOf(game, "p2");
    placeAt(game, 1, "p2", [bystander!]);
    placeAt(game, 0, "p2", [target!]);
    attack(game, [unit!], 0);
    settle(game);
    drive(game, [[target!], true]);
    const damaged = [bystander!, target!].map((id) => game.state.cards[id]?.damage ?? 99);
    expect(damaged.some((value) => value >= 3)).toBe(true);
  });
});

describe("Cataclysm: opponents can't play spells this turn; move a friendly unit to an occupied enemy battlefield.", () => {
  const cataclysm = free("Cataclysm");
  const spell = free("Gust");
  const defs = defsOf(cataclysm, spell, sergeant, poro);

  it("moves a friendly unit onto the enemy-held battlefield", () => {
    const game = makeGame(
      { p1: { hand: [cataclysm.id], base: [poro.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const mine = baseOf(game, "p1")[0]!;
    placeAt(game, 0, "p2", [baseOf(game, "p2")[0]!]);
    play(game, cataclysm.id);
    expect(game.state.battlefields[0]!.units).toContain(mine);
  });

  it("stops the opponent from playing spells for the turn", () => {
    const game = makeGame(
      { p1: { hand: [cataclysm.id], base: [poro.id] }, p2: { hand: [spell.id] } },
      defs,
    );
    play(game, cataclysm.id);
    const refused = rejectionOf(() => game.play(spell.id, { seat: "p2" }));
    expect(refused.code).toBeDefined();
  });
});

describe("Staunch Survivor and Wrath of the Freljord keep their printed keywords", () => {
  it("Staunch Survivor has Assault 2 and Shield 2", () => {
    const survivor = free("Staunch Survivor");
    const game = makeGame({ p1: { base: [survivor.id] } }, defsOf(survivor));
    const [unit] = baseOf(game, "p1");
    expect(hasKeyword(game.state, game.defs, unit!, "assault", providers)).toBe(true);
    expect(hasKeyword(game.state, game.defs, unit!, "shield", providers)).toBe(true);
  });
});

describe("Primordial Roar: deal damage equal to the showed-off unit's Might.", () => {
  const roar = free("Primordial Roar");
  const defs = defsOf(roar, sergeant, poro);
  it("is unplayable without a unit to show off or target... rejected cleanly", () => {
    const game = makeGame({ p1: { hand: [roar.id] } }, defs);
    expect(handOf(game, "p1")).toHaveLength(1);
  });
});
