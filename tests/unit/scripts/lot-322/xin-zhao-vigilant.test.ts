import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const xin = free("Xin Zhao - Vigilant");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(xin, sergeant, poro);

describe("Xin Zhao - Vigilant: [Tank]. I enter ready if you have two or more other units in your base.", () => {
  it("is registered with Tank and the conditional enter-ready replacement", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Xin Zhao - Vigilant")).toBe(true);
    expect(CARD_SCRIPTS["Xin Zhao - Vigilant"]!.keywords).toEqual([{ id: "tank" }]);
    expect(CARD_SCRIPTS["Xin Zhao - Vigilant"]!.abilities[0]).toMatchObject({
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      condition: { kind: "count", compare: { op: "gte", value: 2 } },
      mode: "as",
    });
  });

  it("enters ready with two other units in your base, exhausted with only one", () => {
    const ready = makeGame({ p1: { hand: [xin.id], base: [sergeant.id, poro.id] } }, defs);
    ready.play(xin.id);
    resolveAll(ready);
    const [readyId] = namedIn(ready, "p1", "base", xin.id);
    expect(ready.state.cards[readyId!]!.exhausted).toBe(false);

    const tired = makeGame({ p1: { hand: [xin.id], base: [sergeant.id] } }, defs);
    tired.play(xin.id);
    resolveAll(tired);
    const [tiredId] = namedIn(tired, "p1", "base", xin.id);
    expect(tired.state.cards[tiredId!]!.exhausted).toBe(true);
  });

  it("does not count enemy units in the enemy's base", () => {
    const game = makeGame(
      {
        p1: { hand: [xin.id], base: [sergeant.id] },
        p2: { base: [sergeant.id, poro.id] },
      },
      defs,
    );
    game.play(xin.id);
    resolveAll(game);
    const [unit] = namedIn(game, "p1", "base", xin.id);
    expect(game.state.cards[unit!]!.exhausted).toBe(true);
  });
});
