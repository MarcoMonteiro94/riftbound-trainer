import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  conquerWith,
  defsOf,
  free,
  makeGame,
  namedIn,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const hunter = free("Gemhand Hunter");
const defs = defsOf(hunter);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Gemhand Hunter: [Hunt]. [Level 6][>] I have +1 Might.", () => {
  it("is registered with Hunt and Level 6", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Gemhand Hunter")).toBe(true);
    expect(CARD_SCRIPTS["Gemhand Hunter"]!.keywords).toContainEqual({ id: "hunt" });
    expect(CARD_SCRIPTS["Gemhand Hunter"]!.keywords).toContainEqual(
      expect.objectContaining({ id: "level", value: 6 }),
    );
  });

  it("has 2 Might below Level 6 and 3 Might at 6+ XP", () => {
    const below = makeGame({ p1: { base: [hunter.id] } }, defs);
    const [belowId] = namedIn(below, "p1", "base", hunter.id);
    expect(mightOf(below, belowId!)).toBe(2);
    below.edit((draft) => {
      draft.players.p1.xp = 5;
    });
    expect(mightOf(below, belowId!)).toBe(2);

    const at = makeGame({ p1: { base: [hunter.id] } }, defs);
    at.edit((draft) => {
      draft.players.p1.xp = 6;
    });
    const [atId] = namedIn(at, "p1", "base", hunter.id);
    expect(mightOf(at, atId!)).toBe(3);
  });

  it("Hunt gains 1 XP when it conquers", () => {
    const game = makeGame({ p1: { base: [hunter.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", hunter.id);
    conquerWith(game, [unit!]);
    settle(game);
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(1);
  });
});
