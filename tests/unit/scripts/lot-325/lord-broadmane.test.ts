import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll } from "./helpers";

const lord = free("Lord Broadmane");
const unit = free("Vanguard Sergeant");
const defs = defsOf(lord, unit);
const providers = DEFAULT_RULES.effectProviders;

const keywordIds = (game: ReturnType<typeof makeGame>, id: string) =>
  keywordsOf(game.state, game.defs, id as never, providers).map((kw) => kw.id);

describe("Lord Broadmane: [Ambush]. When you play me, give your other units here [Assault] this turn.", () => {
  it("is registered with Ambush and the play trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Lord Broadmane")).toBe(true);
    expect(CARD_SCRIPTS["Lord Broadmane"]!.keywords).toEqual([{ id: "ambush" }]);
    expect(CARD_SCRIPTS["Lord Broadmane"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "grantKeyword",
        keyword: "assault",
        duration: "thisTurn",
        target: { type: "unit", controller: "friendly", location: "here", self: false },
      },
    });
  });

  it("gives other friendly units here Assault this turn, not itself or units elsewhere", () => {
    const game = makeGame(
      {
        p1: { hand: [lord.id], base: [unit.id, unit.id] },
        p2: { base: [unit.id] },
      },
      defs,
    );
    const [ally, away] = namedIn(game, "p1", "base", unit.id);
    const [enemy] = namedIn(game, "p2", "base", unit.id);
    placeAt(game, 0, "p2", [enemy!]);
    placeAt(game, 0, "p1", [ally!]);
    game.play(lord.id, { location: { kind: "battlefield", id: game.state.battlefields[0]!.card } });
    resolveAll(game);
    const lordId = game.state.battlefields[0]!.units.find(
      (id) => game.state.cards[id]!.defId === lord.id,
    )!;
    expect(keywordIds(game, ally!)).toContain("assault");
    expect(keywordIds(game, lordId)).not.toContain("assault");
    expect(keywordIds(game, away!)).not.toContain("assault");
    expect(keywordIds(game, enemy!)).not.toContain("assault");
  });
});
