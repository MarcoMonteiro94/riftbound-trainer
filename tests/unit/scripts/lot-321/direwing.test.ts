import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn } from "./helpers";

const direwing = free("Direwing");
const drakehound = free("Eager Drakehound");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(direwing, drakehound, sergeant);

describe("Direwing: I enter ready if you control another Dragon.", () => {
  it("is registered with the conditional ready replacement", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Direwing")).toBe(true);
    expect(CARD_SCRIPTS["Direwing"]!.abilities[0]).toMatchObject({
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      condition: {
        kind: "count",
        filter: { type: "unit", controller: "friendly", tags: ["Dragon"], not: { self: true } },
        compare: { op: "gte", value: 1 },
      },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    });
  });

  it("enters ready when you control another Dragon", () => {
    const game = makeGame({ p1: { hand: [direwing.id], base: [drakehound.id] } }, defs);
    game.play(direwing.id);
    const [unit] = namedIn(game, "p1", "base", direwing.id);
    expect(game.state.cards[unit!]!.exhausted).toBe(false);
  });

  it("enters exhausted with no other Dragon you control", () => {
    const game = makeGame({ p1: { hand: [direwing.id], base: [sergeant.id] } }, defs);
    game.play(direwing.id);
    const [unit] = namedIn(game, "p1", "base", direwing.id);
    expect(game.state.cards[unit!]!.exhausted).toBe(true);
  });

  it("does not count an enemy Dragon", () => {
    const game = makeGame({ p1: { hand: [direwing.id] }, p2: { base: [drakehound.id] } }, defs);
    game.play(direwing.id);
    const [unit] = namedIn(game, "p1", "base", direwing.id);
    expect(game.state.cards[unit!]!.exhausted).toBe(true);
  });
});
