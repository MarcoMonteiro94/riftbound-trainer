import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll } from "./helpers";

const card = free("Inferna");
const ally = free("Vanguard Sergeant");
const enemy = free("Vanguard Sergeant");
const defs = defsOf(card, ally, enemy);
const providers = DEFAULT_RULES.effectProviders;

describe("Inferna: [Ambush]. [Assault 2].", () => {
  it("is registered with Ambush and Assault 2", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Inferna")).toBe(true);
    expect(CARD_SCRIPTS["Inferna"]!.keywords).toEqual([
      { id: "ambush" },
      { id: "assault", value: 2 },
    ]);
  });

  it("enters exhausted with Assault 2 when played normally", () => {
    const game = makeGame({ p1: { hand: [card.id] } }, defs);
    game.play(card.id);
    resolveAll(game);
    const [unit] = namedIn(game, "p1", "base", card.id);
    expect(game.state.cards[unit!]!.exhausted).toBe(true);
    expect(keywordsOf(game.state, game.defs, unit!, providers)).toEqual([
      { id: "ambush" },
      { id: "assault", value: 2 },
    ]);
    expect(getMight(game.state, game.defs, unit!, providers)).toBe(1);
  });

  it("can be played as an Ambush reaction to a battlefield where you have units", () => {
    const game = makeGame(
      { p1: { hand: [card.id], base: [ally.id] }, p2: { base: [enemy.id] } },
      defs,
    );
    const battlefield = game.state.battlefields[0]!.card;
    const [allyId] = namedIn(game, "p1", "base", ally.id);
    const [enemyId] = namedIn(game, "p2", "base", enemy.id);
    placeAt(game, 0, "p2", [enemyId!]);
    placeAt(game, 0, "p1", [allyId!]);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p1";
    });
    game.play(card.id, { seat: "p1", location: { kind: "battlefield", id: battlefield } });
    resolveAll(game);
    const played = game.state.battlefields[0]!.units.filter(
      (id) => game.state.cards[id]!.defId === card.id,
    );
    expect(played).toHaveLength(1);
  });

  it("rejects an Ambush play to a battlefield where you have no units", () => {
    const game = makeGame({ p1: { hand: [card.id] } }, defs);
    expect(() =>
      game.play(card.id, {
        location: { kind: "battlefield", id: game.state.battlefields[1]!.card },
      }),
    ).toThrow();
  });
});
