import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const soldier = free("Bandle Soldier");
const defs = defsOf(soldier);

describe("Bandle Soldier: [Level 3][>] I enter ready.", () => {
  it("is registered with the Level 3 enter-ready replacement", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Bandle Soldier")).toBe(true);
    expect(CARD_SCRIPTS["Bandle Soldier"]!.abilities[0]).toMatchObject({
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      condition: { kind: "xp", whose: "you", compare: { op: "gte", value: 3 } },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    });
  });

  it("enters exhausted below 3 XP and ready at 3+ XP", () => {
    const below = makeGame({ p1: { hand: [soldier.id] } }, defs);
    below.edit((draft) => {
      draft.players.p1.xp = 2;
    });
    below.play(soldier.id);
    resolveAll(below);
    const [tired] = namedIn(below, "p1", "base", soldier.id);
    expect(below.state.cards[tired!]!.exhausted).toBe(true);

    const at = makeGame({ p1: { hand: [soldier.id] } }, defs);
    at.edit((draft) => {
      draft.players.p1.xp = 3;
    });
    at.play(soldier.id);
    resolveAll(at);
    const [ready] = namedIn(at, "p1", "base", soldier.id);
    expect(at.state.cards[ready!]!.exhausted).toBe(false);
  });
});
