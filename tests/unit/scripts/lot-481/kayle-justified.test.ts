import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  hasKeyword,
  keywordValue,
  legalIntents,
  type CardInstanceId,
  type IntentInput,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  makeGame,
  mightOf,
  namedIn,
  rejectionOf,
  resolveAll,
  setPool,
  type Game,
} from "./helpers";

const kayle = def("Kayle - Justified");
const defs = defsOf(kayle);
const providers = DEFAULT_RULES.effectProviders;

function empowerIntent(game: Game, id: CardInstanceId) {
  return legalIntents(game.state, "p1", game.defs).find(
    (candidate): candidate is Extract<IntentInput, { type: "activateAbility" }> =>
      candidate.type === "activateAbility" &&
      candidate.sourceId === id &&
      candidate.abilityId === "kw:empower:0",
  );
}

function empowerOnce(game: Game, id: CardInstanceId) {
  const intent = empowerIntent(game, id);
  expect(intent).toBeDefined();
  game.apply(intent!);
  resolveAll(game);
}

describe("Kayle - Justified: Empower up to three times, +2 Might per time, Deflect 3 and Ganking at three.", () => {
  it("is registered with the Empower cost, the limit of three and the scaling Might", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Kayle - Justified")).toBe(true);
    expect(CARD_SCRIPTS["Kayle - Justified"]!.empowerLimit).toBe(3);
    expect(CARD_SCRIPTS["Kayle - Justified"]!.keywords?.[0]).toEqual({
      id: "empower",
      value: { energy: 3 },
    });
  });

  it("can be Empowered three times, growing +2 Might each time", () => {
    const game = makeGame({ p1: { base: [kayle.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", kayle.id) as [CardInstanceId];
    setPool(game, 9);
    expect(mightOf(game, id)).toBe(3);
    expect(hasKeyword(game.state, game.defs, id, "deflect", providers)).toBe(false);

    empowerOnce(game, id);
    expect(game.state.cards[id]!.empowerTimes).toBe(1);
    expect(mightOf(game, id)).toBe(5);
    expect(hasKeyword(game.state, game.defs, id, "deflect", providers)).toBe(false);

    empowerOnce(game, id);
    expect(game.state.cards[id]!.empowerTimes).toBe(2);
    expect(mightOf(game, id)).toBe(7);
    expect(hasKeyword(game.state, game.defs, id, "deflect", providers)).toBe(false);

    empowerOnce(game, id);
    expect(game.state.cards[id]!.empowerTimes).toBe(3);
    expect(mightOf(game, id)).toBe(9);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(hasKeyword(game.state, game.defs, id, "deflect", providers)).toBe(true);
    expect(keywordValue(game.state, game.defs, id, "deflect", providers)).toBe(3);
    expect(hasKeyword(game.state, game.defs, id, "ganking", providers)).toBe(true);
  });

  it("cannot be Empowered a fourth time", () => {
    const game = makeGame({ p1: { base: [kayle.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", kayle.id) as [CardInstanceId];
    setPool(game, 12);
    for (let i = 0; i < 3; i += 1) empowerOnce(game, id);
    expect(empowerIntent(game, id)).toBeUndefined();
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: id,
          abilityId: "kw:empower:0",
        }),
      ).code,
    ).toBe("condition_not_met");
  });
});
