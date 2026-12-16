import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, hasKeyword, keywordValue } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, type Game } from "./helpers";

const providers = DEFAULT_RULES.effectProviders;
const disciple = free("Disciple of Shen");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(disciple, sergeant, poro);

function shield(game: Game, id: string): number {
  return keywordValue(game.state, game.defs, id as never, "shield", providers);
}

describe("Disciple of Shen: [Hidden]. Shield 3 at a battlefield with exactly one other unit you control.", () => {
  it("is registered with Hidden and the conditional Shield passive", () => {
    expect(CARD_SCRIPTS["Disciple of Shen"]!.keywords).toEqual([{ id: "hidden" }]);
    expect(CARD_SCRIPTS["Disciple of Shen"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "grantKeyword", keyword: { id: "shield", value: 3 } },
        },
      ],
    });
  });

  it("has Shield 3 at a battlefield with exactly one other friendly unit", () => {
    const game = makeGame({ p1: { base: [disciple.id, sergeant.id] } }, defs);
    const [self] = namedIn(game, "p1", "base", disciple.id);
    const [other] = namedIn(game, "p1", "base", sergeant.id);
    placeAt(game, 0, "p1", [self!, other!]);
    expect(hasKeyword(game.state, game.defs, self!, "shield", providers)).toBe(true);
    expect(shield(game, self!)).toBe(3);
  });

  it("has no Shield alone or with two other friendly units", () => {
    const alone = makeGame({ p1: { base: [disciple.id] } }, defs);
    const [self] = namedIn(alone, "p1", "base", disciple.id);
    placeAt(alone, 0, "p1", [self!]);
    expect(hasKeyword(alone.state, alone.defs, self!, "shield", providers)).toBe(false);

    const crowded = makeGame({ p1: { base: [disciple.id, sergeant.id, poro.id] } }, defs);
    const [crowdedSelf] = namedIn(crowded, "p1", "base", disciple.id);
    const [allyA] = namedIn(crowded, "p1", "base", sergeant.id);
    const [allyB] = namedIn(crowded, "p1", "base", poro.id);
    placeAt(crowded, 0, "p1", [crowdedSelf!, allyA!, allyB!]);
    expect(hasKeyword(crowded.state, crowded.defs, crowdedSelf!, "shield", providers)).toBe(false);
  });

  it("has no Shield at the Base with one other friendly unit", () => {
    const game = makeGame({ p1: { base: [disciple.id, sergeant.id] } }, defs);
    const [self] = namedIn(game, "p1", "base", disciple.id);
    expect(hasKeyword(game.state, game.defs, self!, "shield", providers)).toBe(false);
  });
});
