import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, hasKeyword } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll, settle } from "./helpers";

const chakram = free("Chakram Dancer");
const poro = free("Daring Poro");
const gust = free("Gust");
const defs = defsOf(chakram, poro, gust);
const providers = DEFAULT_RULES.effectProviders;
const shield = (game: ReturnType<typeof makeGame>, id: string) =>
  hasKeyword(game.state, game.defs, id as never, "shield", providers);

describe("Chakram Dancer: [Ambush]. When you play me, give your other units here [Shield] this turn.", () => {
  it("is registered with Ambush and the play Shield trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Chakram Dancer")).toBe(true);
    expect(CARD_SCRIPTS["Chakram Dancer"]!.keywords).toEqual([{ id: "ambush" }]);
    expect(CARD_SCRIPTS["Chakram Dancer"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "grantKeyword",
        target: {
          type: "unit",
          controller: "friendly",
          location: "here",
          not: { self: true },
        },
        keyword: "shield",
        duration: "thisTurn",
      },
    });
  });

  it("gives Shield to your other units here this turn, not to itself, units elsewhere or enemies", () => {
    const game = makeGame(
      {
        p1: {
          hand: [chakram.id],
          base: [poro.id, poro.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
        p2: { base: [poro.id, poro.id], mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [here] = namedIn(game, "p1", "base", poro.id);
    const [elsewhere] = namedIn(game, "p1", "base", poro.id).filter((id) => id !== here);
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p1", [here!]);
    placeAt(game, 0, "p2", [enemy!]);
    const field = game.state.battlefields[0]!.card;
    game.play(chakram.id, { location: { kind: "battlefield", id: field } });
    resolveAll(game);
    const [dancerId] = namedIn(game, "p1", "base", chakram.id).concat(
      game.state.battlefields[0]!.units.filter((id) => game.state.cards[id]!.defId === chakram.id),
    );
    expect(shield(game, here!)).toBe(true);
    expect(shield(game, dancerId!)).toBe(false);
    expect(shield(game, elsewhere!)).toBe(false);
    expect(shield(game, enemy!)).toBe(false);
  });

  it("the Shield lasts only this turn", () => {
    const game = makeGame(
      {
        p1: { hand: [chakram.id], base: [poro.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [here] = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 0, "p1", [here!]);
    const field = game.state.battlefields[0]!.card;
    game.play(chakram.id, { location: { kind: "battlefield", id: field } });
    resolveAll(game);
    expect(shield(game, here!)).toBe(true);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    resolveAll(game);
    expect(shield(game, here!)).toBe(false);
  });

  it("has Ambush", () => {
    const game = makeGame({ p1: { base: [chakram.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", chakram.id);
    expect(hasKeyword(game.state, game.defs, id!, "ambush", providers)).toBe(true);
  });
});
