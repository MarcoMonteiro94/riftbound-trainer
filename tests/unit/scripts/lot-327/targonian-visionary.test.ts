import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, type Game } from "./helpers";

const visionary = free("Targonian Visionary");
const defs = defsOf(visionary);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Targonian Visionary: [Level 11][>] I have +4 Might.", () => {
  it("is registered with Level 11", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Targonian Visionary")).toBe(true);
    expect(CARD_SCRIPTS["Targonian Visionary"]!.keywords).toContainEqual(
      expect.objectContaining({ id: "level", value: 11 }),
    );
  });

  it("has 6 Might below Level 11 and 10 Might at 11+ XP", () => {
    const below = makeGame({ p1: { base: [visionary.id] } }, defs);
    below.edit((draft) => {
      draft.players.p1.xp = 10;
    });
    const [belowId] = namedIn(below, "p1", "base", visionary.id);
    expect(mightOf(below, belowId!)).toBe(6);

    const at = makeGame({ p1: { base: [visionary.id] } }, defs);
    at.edit((draft) => {
      draft.players.p1.xp = 11;
    });
    const [atId] = namedIn(at, "p1", "base", visionary.id);
    expect(mightOf(at, atId!)).toBe(10);
  });
});
