import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, settle } from "./helpers";

const mirror = free("Mirror Image");
const model = free("Vanguard Sergeant");
const enemyModel = free("Daring Poro");
const defs = defsOf(mirror, model, enemyModel);
const providers = DEFAULT_RULES.effectProviders;

describe("Mirror Image: Choose a unit. Play a ready Reflection token to your base. It becomes a copy of that unit. Give it [Temporary].", () => {
  it("is registered with the copy token at your base and Temporary", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Mirror Image")).toBe(true);
    expect(CARD_SCRIPTS["Mirror Image"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
        {
          kind: "playToken",
          token: "Reflection",
          count: 1,
          location: "base",
          exhausted: false,
          keywords: [{ id: "temporary" }],
          bind: "token",
        },
        { kind: "doThis", step: { kind: "copyTraits", from: { bound: "unit" } } },
      ],
    });
  });

  it("plays a ready Reflection token at your base copying the chosen friendly unit", () => {
    const game = makeGame({ p1: { hand: [mirror.id], base: [model.id] } }, defs);
    const [source] = namedIn(game, "p1", "base", model.id);
    game.play(mirror.id);
    resolveAll(game);
    const copy = game.state.players.p1.base.find((id) => id !== source);
    expect(copy).toBeDefined();
    expect(game.state.cards[copy!]).toMatchObject({
      defId: model.id,
      owner: "p1",
      controller: "p1",
      token: true,
      exhausted: false,
    });
    expect(getMight(game.state, game.defs, copy!, providers)).toBe(4);
    expect(keywordsOf(game.state, game.defs, copy!, providers)).toContainEqual({
      id: "temporary",
    });
  });

  it("may copy an enemy unit, offering every unit on the board", () => {
    const game = makeGame(
      { p1: { hand: [mirror.id], base: [model.id] }, p2: { base: [enemyModel.id] } },
      defs,
    );
    const [friendly] = namedIn(game, "p1", "base", model.id);
    const [enemy] = namedIn(game, "p2", "base", enemyModel.id);
    game.play(mirror.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const options = game.state.pendingDecision!.options as readonly string[];
    expect([...options].sort()).toEqual([friendly!, enemy!].sort());
    game.decide([enemy!]);
    resolveAll(game);
    const copy = game.state.players.p1.base.find((id) => id !== friendly);
    expect(copy).toBeDefined();
    expect(game.state.cards[copy!]).toMatchObject({
      defId: enemyModel.id,
      controller: "p1",
      token: true,
      exhausted: false,
    });
    expect(game.state.cards[enemy!]!.defId).toBe(enemyModel.id);
    expect(game.state.cards[enemy!]!.token).toBeUndefined();
  });

  it("cannot be played without a unit on the board", () => {
    const game = makeGame({ p1: { hand: [mirror.id] } }, defs);
    expect(rejectionOf(() => game.play(mirror.id)).code).toBe("no_legal_targets");
  });
});
