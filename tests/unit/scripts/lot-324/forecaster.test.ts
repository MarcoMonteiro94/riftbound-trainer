import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, settle, type Game } from "./helpers";

const forecaster = free("Forecaster");
const mech = free("Mega-Mech");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(forecaster, mech, sergeant, gust);
const providers = DEFAULT_RULES.effectProviders;
const keywordIds = (game: Game, id: string) =>
  keywordsOf(game.state, game.defs, id as never, providers).map(({ id }) => id);

describe("Forecaster: Your Mechs have [Vision].", () => {
  it("is registered with the friendly Mech Vision passive", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Forecaster")).toBe(true);
    expect(CARD_SCRIPTS["Forecaster"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly", tags: ["Mech"] },
          op: { kind: "grantKeyword", keyword: { id: "vision" } },
        },
      ],
    });
  });

  it("gives Vision to your Mechs only, including itself", () => {
    const game = makeGame(
      {
        p1: { base: [forecaster.id, mech.id, sergeant.id] },
        p2: { base: [mech.id] },
      },
      defs,
    );
    const [self] = namedIn(game, "p1", "base", forecaster.id);
    const [friendlyMech] = namedIn(game, "p1", "base", mech.id);
    const [nonMech] = namedIn(game, "p1", "base", sergeant.id);
    const [enemyMech] = namedIn(game, "p2", "base", mech.id);
    expect(keywordIds(game, self!)).toContain("vision");
    expect(keywordIds(game, friendlyMech!)).toContain("vision");
    expect(keywordIds(game, nonMech!)).not.toContain("vision");
    expect(keywordIds(game, enemyMech!)).not.toContain("vision");
  });

  it("a friendly Mech played while Forecaster is on the board triggers Vision", () => {
    const game = makeGame(
      {
        p1: {
          base: [forecaster.id],
          hand: [mech.id],
          mainDeck: [gust.id, gust.id, gust.id],
        },
      },
      defs,
    );
    game.play(mech.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      seat: "p1",
    });
  });
});
