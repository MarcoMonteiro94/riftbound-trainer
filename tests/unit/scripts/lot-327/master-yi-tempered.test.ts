import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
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

const yi = free("Master Yi - Tempered");
const defs = defsOf(yi);
const providers = DEFAULT_RULES.effectProviders;
const keywordIds = (game: Game, id: string) =>
  keywordsOf(game.state, game.defs, id as never, providers).map(({ id }) => id);

describe("Master Yi - Tempered: [Hunt 2]. [Level 6][>] I have [Deflect] and [Ganking].", () => {
  it("is registered with Hunt 2 and Level 6", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Master Yi - Tempered")).toBe(true);
    expect(CARD_SCRIPTS["Master Yi - Tempered"]!.keywords).toContainEqual({ id: "hunt", value: 2 });
    expect(CARD_SCRIPTS["Master Yi - Tempered"]!.keywords).toContainEqual(
      expect.objectContaining({ id: "level", value: 6 }),
    );
  });

  it("gains Deflect and Ganking only at 6+ XP", () => {
    const below = makeGame({ p1: { base: [yi.id] } }, defs);
    below.edit((draft) => {
      draft.players.p1.xp = 5;
    });
    const [belowId] = namedIn(below, "p1", "base", yi.id);
    expect(keywordIds(below, belowId!)).not.toContain("deflect");
    expect(keywordIds(below, belowId!)).not.toContain("ganking");

    const at = makeGame({ p1: { base: [yi.id] } }, defs);
    at.edit((draft) => {
      draft.players.p1.xp = 6;
    });
    const [atId] = namedIn(at, "p1", "base", yi.id);
    expect(keywordIds(at, atId!)).toEqual(expect.arrayContaining(["deflect", "ganking"]));
  });

  it("Hunt 2 gains 2 XP when it conquers", () => {
    const game = makeGame({ p1: { base: [yi.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", yi.id);
    conquerWith(game, [unit!]);
    settle(game);
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(2);
  });
});
