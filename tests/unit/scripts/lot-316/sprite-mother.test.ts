import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { cast, defsOf, free, makeGame, namedIn, resolveAll, def } from "./helpers";

const mother = free("Sprite Mother");
const defs = defsOf(mother, def("Mind Rune"));
const providers = DEFAULT_RULES.effectProviders;

describe("Sprite Mother: When you play me, play a ready 3 Might Sprite token with [Temporary] here.", () => {
  it("is registered", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Sprite Mother")).toBe(true);
  });

  it("plays a ready 3 Might Sprite token in the base when played there", () => {
    const game = makeGame({ p1: { hand: [mother.id] } }, defs);
    cast(game, mother.id);
    expect(namedIn(game, "p1", "base", mother.id)).toHaveLength(1);
    const tokens = namedIn(game, "p1", "base", "token:Sprite");
    expect(tokens).toHaveLength(1);
    const token = tokens[0]!;
    expect(game.state.cards[token]).toMatchObject({ token: true, exhausted: false });
    expect(keywordsOf(game.state, game.defs, token, providers)).toContainEqual({ id: "temporary" });
    expect(game.defs[game.state.cards[token]!.defId]!.might).toBe(3);
  });

  it("plays the Sprite token at the battlefield where it was played", () => {
    const game = makeGame({ p1: { hand: [mother.id] } }, defs);
    const field = game.state.battlefields[0]!.card;
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
    });
    game.play(mother.id, { location: { kind: "battlefield", id: field } });
    resolveAll(game);
    expect(
      game.state.battlefields[0]!.units.filter((id) => game.state.cards[id]!.defId === mother.id),
    ).toHaveLength(1);
    expect(
      game.state.battlefields[0]!.units.filter(
        (id) => game.state.cards[id]!.defId === "token:Sprite",
      ),
    ).toHaveLength(1);
    expect(namedIn(game, "p1", "base", "token:Sprite")).toHaveLength(0);
  });

  it("still enters when there is no room for the token", () => {
    const game = makeGame(
      { p1: { hand: [mother.id] }, p2: { base: [free("Vanguard Sergeant").id] } },
      defsOf(mother, free("Vanguard Sergeant"), def("Mind Rune")),
    );
    cast(game, mother.id);
    expect(namedIn(game, "p1", "base", mother.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", "token:Sprite")).toHaveLength(1);
    expect(namedIn(game, "p2", "base", free("Vanguard Sergeant").id)).toHaveLength(1);
  });
});
