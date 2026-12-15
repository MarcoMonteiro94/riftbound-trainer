import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { becomeField, defsOf, free, makeGame, namedIn, placeAt } from "./helpers";

const altar = free("Black Flame Altar");
const sprite = free("Sprite // Buff");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(altar, sprite, sergeant);
const providers = DEFAULT_RULES.effectProviders;

describe("Black Flame Altar: Units here with [Temporary] have [Shield].", () => {
  it("is registered with the passive Shield grant", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Black Flame Altar")).toBe(true);
    expect(CARD_SCRIPTS["Black Flame Altar"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", location: "here", keyword: "temporary" },
          op: { kind: "grantKeyword", keyword: { id: "shield" } },
        },
      ],
    });
  });

  it("grants Shield only to Temporary units at this battlefield, both sides'", () => {
    const game = makeGame(
      { p1: { base: [sprite.id, sergeant.id] }, p2: { base: [sprite.id, sergeant.id] } },
      defs,
    );
    becomeField(game, 0, "Black Flame Altar", "p1");
    const [mySprite, mySergeant] = namedIn(game, "p1", "base", sprite.id).concat(
      namedIn(game, "p1", "base", sergeant.id),
    );
    const [enemySprite, enemySergeant] = namedIn(game, "p2", "base", sprite.id).concat(
      namedIn(game, "p2", "base", sergeant.id),
    );
    placeAt(game, 0, "p1", [mySprite!, mySergeant!]);
    placeAt(game, 0, "p2", [enemySprite!, enemySergeant!]);
    const keywordIds = (id: string) =>
      keywordsOf(game.state, game.defs, id as never, providers).map(({ id: keyword }) => keyword);
    expect(keywordIds(mySprite!)).toContain("shield");
    expect(keywordIds(enemySprite!)).toContain("shield");
    expect(keywordIds(mySergeant!)).not.toContain("shield");
    expect(keywordIds(enemySergeant!)).not.toContain("shield");
  });

  it("does not grant Shield to a Temporary unit away from the battlefield", () => {
    const game = makeGame({ p1: { base: [sprite.id, sergeant.id] } }, defs);
    becomeField(game, 0, "Black Flame Altar", "p1");
    const [mySprite] = namedIn(game, "p1", "base", sprite.id);
    expect(
      keywordsOf(game.state, game.defs, mySprite!, providers).map(({ id }) => id),
    ).not.toContain("shield");
  });
});
