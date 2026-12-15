import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, toBattlefield, type Game } from "./helpers";

const taric = free("Taric - Protector");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(taric, sergeant);
const providers = DEFAULT_RULES.effectProviders;

const hasKeyword = (game: Game, id: CardInstanceId, keyword: string) =>
  keywordsOf(game.state, game.defs, id, providers).some((entry) => entry.id === keyword);

describe("Taric - Protector: [Shield]. [Tank]. Other friendly units here have [Shield].", () => {
  it("is registered with its keywords and the here passive", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Taric - Protector")).toBe(true);
    expect(CARD_SCRIPTS["Taric - Protector"]!.keywords).toEqual([{ id: "shield" }, { id: "tank" }]);
    expect(CARD_SCRIPTS["Taric - Protector"]!.abilities).toHaveLength(1);
  });

  it("grants Shield only to other friendly units at the same battlefield", () => {
    const game = makeGame(
      {
        p1: { base: [taric.id, sergeant.id, sergeant.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", taric.id);
    const [sameField, elsewhere] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p1", [unit!, sameField!, enemy!]);
    toBattlefield(game, elsewhere!, 1);

    expect(hasKeyword(game, unit!, "shield")).toBe(true);
    expect(hasKeyword(game, unit!, "tank")).toBe(true);
    expect(hasKeyword(game, sameField!, "shield")).toBe(true);
    expect(hasKeyword(game, sameField!, "tank")).toBe(false);
    expect(hasKeyword(game, elsewhere!, "shield")).toBe(false);
    expect(hasKeyword(game, enemy!, "shield")).toBe(false);
  });
});
