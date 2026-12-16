import { describe, expect, it } from "vitest";
import { legalIntents } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  mightOf,
  namedIn,
  probeSpell,
  rejectionOf,
  resolveAll,
  setExhausted,
  setPool,
  type Game,
} from "./helpers";

const wolf = free("Hungry Wolf");
const poro = free("Daring Poro");
const chooseEnemy = probeSpell("choose-enemy", "Choose Enemy", {
  kind: "sequence",
  steps: [
    {
      kind: "choose",
      filter: { type: "unit", controller: "enemy" },
      count: { exact: 1 },
      bind: "unit",
    },
    { kind: "giveMight", target: { bound: "unit" }, amount: 0, duration: "thisTurn" },
  ],
});
const chooseAny = probeSpell("choose-any", "Choose Any", {
  kind: "sequence",
  steps: [
    { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
    { kind: "giveMight", target: { bound: "unit" }, amount: 0, duration: "thisTurn" },
  ],
});
const defs = defsOf(wolf, poro, chooseEnemy.def, chooseAny.def);

function stage() {
  const game = makeGame(
    {
      p1: { base: [wolf.id], hand: [chooseEnemy.def.id, chooseAny.def.id] },
      p2: { base: [poro.id] },
    },
    defs,
    [chooseEnemy.script, chooseAny.script],
  );
  const [wolfId] = namedIn(game, "p1", "base", wolf.id);
  setExhausted(game, wolfId!, true);
  return { game, wolfId: wolfId! };
}

function activate(game: Game, id: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: id as never,
    abilityId: "readyAndBuffAfterChoosingEnemy",
  });
}

describe("Hungry Wolf: [order]: Ready me and give me +1 Might this turn. Use only if you've chosen an enemy unit this turn and only once each turn.", () => {
  it("is registered with the order cost, chosen-enemy condition and once-per-turn limit", () => {
    expect(CARD_SCRIPTS["Hungry Wolf"]!.abilities[0]).toMatchObject({
      kind: "activated",
      cost: { power: ["order"] },
      limit: { per: "turn", times: 1 },
      condition: {
        kind: "chosenCount",
        whose: "you",
        target: { type: "unit", controller: "enemy" },
        compare: { op: "gte", value: 1 },
      },
    });
  });

  it("cannot be activated before choosing an enemy unit, nor after choosing only a friendly one", () => {
    const { game, wolfId } = stage();
    setPool(game, 0, { order: 1 });
    expect(() => activate(game, wolfId)).toThrow();
    const offers = legalIntents(game.state, "p1", game.defs).filter(
      (intent) =>
        intent.type === "activateAbility" && intent.abilityId === "readyAndBuffAfterChoosingEnemy",
    );
    expect(offers).toHaveLength(0);

    game.play(chooseAny.def.id);
    if (game.state.pendingDecision !== null) game.decide([wolfId]);
    resolveAll(game);
    expect(() => activate(game, wolfId)).toThrow();
  });

  it("readies and gives +1 Might this turn after choosing an enemy unit, only once each turn", () => {
    const { game, wolfId } = stage();
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    setPool(game, 0, { order: 1 });
    game.play(chooseEnemy.def.id);
    if (game.state.pendingDecision !== null) game.decide([enemy!]);
    resolveAll(game);
    expect(game.state.turnCounters.targeted.p1).toHaveLength(1);

    const offers = legalIntents(game.state, "p1", game.defs).filter(
      (intent) =>
        intent.type === "activateAbility" &&
        intent.sourceId === wolfId &&
        intent.abilityId === "readyAndBuffAfterChoosingEnemy",
    );
    expect(offers).toHaveLength(1);
    activate(game, wolfId);
    resolveAll(game);
    expect(game.state.cards[wolfId]!.exhausted).toBe(false);
    expect(mightOf(game, wolfId)).toBe(5);
    expect(game.state.runePools.p1.power.order).toBe(0);

    setPool(game, 0, { order: 1 });
    expect(rejectionOf(() => activate(game, wolfId)).code).toBe("ability_limit_reached");
  });
});
