import { describe, expect, it } from "vitest";
import { isLegal, STARTER_DECKS, validateDeck } from "@/lib/sim/cards";
import { DEFAULT_RULES, hasKeyword, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, makeGame, mightOf, namedIn, placeAt, toBase } from "./helpers";

const spiderling = def("Spiderling");
const poro = def("Daring Poro");
const defs = defsOf(spiderling, poro);
const providers = DEFAULT_RULES.effectProviders;

describe("Spiderling: [Hidden]. +1 Might for each other friendly unit here with my name. Any number in your deck.", () => {
  it("is registered with Hidden and the any-number deck rule", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Spiderling")).toBe(true);
    expect(CARD_SCRIPTS["Spiderling"]!.keywords).toEqual([{ id: "hidden" }]);
    expect(CARD_SCRIPTS["Spiderling"]!.anyNumberOfCopies).toBe(true);
  });

  it("gets +1 Might for each other friendly Spiderling here, not enemies or other names", () => {
    const game = makeGame(
      {
        p1: { base: [spiderling.id, spiderling.id, spiderling.id, poro.id] },
        p2: { base: [spiderling.id] },
      },
      defs,
    );
    const [a, b, c] = namedIn(game, "p1", "base", spiderling.id) as [
      CardInstanceId,
      CardInstanceId,
      CardInstanceId,
    ];
    const [p] = namedIn(game, "p1", "base", poro.id) as [CardInstanceId];
    const [enemy] = namedIn(game, "p2", "base", spiderling.id) as [CardInstanceId];
    placeAt(game, 0, "p2", [enemy]);
    placeAt(game, 0, "p1", [a, b, c, p]);
    expect(hasKeyword(game.state, game.defs, a, "hidden", providers)).toBe(true);
    expect(mightOf(game, a)).toBe(3);
    expect(mightOf(game, b)).toBe(3);
    expect(mightOf(game, enemy)).toBe(1);
    toBase(game, c);
    expect(mightOf(game, a)).toBe(2);
    expect(mightOf(game, c)).toBe(1);
  });

  it("allows any number of Spiderlings in a legal deck", () => {
    const annie = STARTER_DECKS.find((deck) => deck.id === "annie")!;
    const mainDeck = annie.mainDeck
      .filter((entry) => entry.name !== "Gust" && entry.name !== "Incinerate")
      .concat({ name: "Spiderling", count: 6 });
    const list = { ...annie, mainDeck };
    expect(validateDeck(list).map((issue) => issue.code)).toEqual([]);
    expect(isLegal(list)).toBe(true);
  });
});
