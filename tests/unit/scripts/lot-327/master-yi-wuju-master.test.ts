import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const wuju = def("Master Yi - Wuju Master");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(wuju, sergeant);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Master Yi - Wuju Master: [Level 6][>] Your units have +1 Might. [Level 11][>] Your units enter ready.", () => {
  it("is registered with Level 6 and the Level 11 enter-ready replacement", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Master Yi - Wuju Master")).toBe(true);
    expect(CARD_SCRIPTS["Master Yi - Wuju Master"]!.keywords).toContainEqual(
      expect.objectContaining({ id: "level", value: 6 }),
    );
    expect(CARD_SCRIPTS["Master Yi - Wuju Master"]!.abilities[0]).toMatchObject({
      kind: "replacement",
      event: "enterBoard",
      filter: { type: "unit", controller: "friendly" },
      condition: { kind: "xp", whose: "you", compare: { op: "gte", value: 11 } },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    });
  });

  it("gives your units +1 Might at 6+ XP, and not the opponent's", () => {
    const below = makeGame(
      { p1: { legend: wuju.id, base: [sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [mineBelow] = namedIn(below, "p1", "base", sergeant.id);
    const [theirsBelow] = namedIn(below, "p2", "base", sergeant.id);
    expect(mightOf(below, mineBelow!)).toBe(4);
    expect(mightOf(below, theirsBelow!)).toBe(4);

    const at = makeGame(
      { p1: { legend: wuju.id, base: [sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    at.edit((draft) => {
      draft.players.p1.xp = 6;
    });
    const [mine] = namedIn(at, "p1", "base", sergeant.id);
    const [theirs] = namedIn(at, "p2", "base", sergeant.id);
    expect(mightOf(at, mine!)).toBe(5);
    expect(mightOf(at, theirs!)).toBe(4);
  });

  it("makes your units enter ready only at 11+ XP", () => {
    const below = makeGame({ p1: { legend: wuju.id, hand: [sergeant.id] } }, defs);
    below.edit((draft) => {
      draft.players.p1.xp = 10;
    });
    below.play(sergeant.id);
    resolveAll(below);
    const [tired] = namedIn(below, "p1", "base", sergeant.id);
    expect(below.state.cards[tired!]!.exhausted).toBe(true);

    const at = makeGame({ p1: { legend: wuju.id, hand: [sergeant.id] } }, defs);
    at.edit((draft) => {
      draft.players.p1.xp = 11;
    });
    at.play(sergeant.id);
    resolveAll(at);
    const [ready] = namedIn(at, "p1", "base", sergeant.id);
    expect(at.state.cards[ready!]!.exhausted).toBe(false);
  });
});
