import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  type Game,
} from "./helpers";

const portal = free("Temporal Portal");
const incinerate = def("Incinerate");
const dummy: CardDefinition = {
  id: "dummy-unit",
  name: "Dummy Unit",
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might: 10,
  tags: [],
};
const defs = defsOf(portal, incinerate, dummy);

function activatePortal(game: Game) {
  const [portalId] = namedIn(game, "p1", "base", portal.id);
  game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: portalId!,
    abilityId: "exhaustNextSpellRepeat",
  });
  resolveAll(game);
  return portalId!;
}

function playIncinerate(game: Game, target: string, takeRepeat: boolean) {
  game.play(incinerate.id);
  for (let guard = 0; guard < 10; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision === null) break;
    if (decision.kind === "chooseObjects") {
      expect(decision.options as readonly string[]).toContain(target);
      game.decide([target]);
      continue;
    }
    if (decision.kind === "yesNo") {
      answer(game, takeRepeat);
      continue;
    }
    throw new Error(`Unexpected decision ${decision.kind}`);
  }
  resolveAll(game);
}

describe("Temporal Portal: [rainbow], [exhaust]: Give the next spell you play this turn [Repeat] equal to its cost.", () => {
  it("is registered with the activated ability and the once Delayed Passive that grants Repeat", () => {
    expect(CARD_SCRIPTS["Temporal Portal"]!.abilities[0]).toMatchObject({
      kind: "activated",
      cost: { power: ["A"], exhaustSelf: true },
      effect: {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn", once: true, filter: { type: "spell" } },
          ability: {
            kind: "passive",
            effects: [
              {
                affects: { type: "spell", controller: "friendly", zone: "chain" },
                op: {
                  kind: "grantKeyword",
                  keyword: { id: "repeat", value: { printedCost: true } },
                },
              },
            ],
          },
        },
      },
    });
  });

  it("gives the next spell [Repeat] equal to its printed cost and repeats its effect when paid", () => {
    const game = makeGame(
      {
        p1: { hand: [incinerate.id], base: [portal.id] },
        p2: { base: [dummy.id] },
      },
      defs,
    );
    const [target] = namedIn(game, "p2", "base", dummy.id);
    placeAt(game, 0, "p2", [target!]);
    game.edit((draft) => {
      draft.runePools.p1.energy = 4;
      draft.runePools.p1.universal = 1;
    });
    const portalId = activatePortal(game);
    expect(game.state.cards[portalId]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.universal).toBe(0);

    playIncinerate(game, target!, true);
    // Incinerate costs 2 and its Repeat costs its printed cost (2): 4 spent, 2 damage twice.
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.cards[target!]!.damage).toBe(4);
  });

  it("declining Repeat only pays the spell's cost and applies its effect once", () => {
    const game = makeGame(
      {
        p1: { hand: [incinerate.id], base: [portal.id] },
        p2: { base: [dummy.id] },
      },
      defs,
    );
    const [target] = namedIn(game, "p2", "base", dummy.id);
    placeAt(game, 0, "p2", [target!]);
    game.edit((draft) => {
      draft.runePools.p1.energy = 4;
      draft.runePools.p1.universal = 1;
    });
    activatePortal(game);
    playIncinerate(game, target!, false);
    expect(game.state.runePools.p1.energy).toBe(2);
    expect(game.state.cards[target!]!.damage).toBe(2);
  });

  it("only applies to the next spell of the turn", () => {
    const game = makeGame(
      {
        p1: { hand: [incinerate.id, incinerate.id], base: [portal.id] },
        p2: { base: [dummy.id, dummy.id] },
      },
      defs,
    );
    const [target] = namedIn(game, "p2", "base", dummy.id);
    placeAt(game, 0, "p2", [target!]);
    game.edit((draft) => {
      draft.runePools.p1.energy = 7;
      draft.runePools.p1.universal = 1;
    });
    activatePortal(game);
    playIncinerate(game, target!, false);
    // Second spell has no [Repeat] question (a question would leave a pending decision).
    game.play(incinerate.id);
    let asked = false;
    for (let guard = 0; guard < 10; guard += 1) {
      const decision = game.state.pendingDecision;
      if (decision === null) break;
      if (decision.kind === "chooseObjects") {
        game.decide([target!]);
        continue;
      }
      if (decision.kind === "yesNo") {
        asked = true;
        answer(game, false);
        continue;
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    }
    resolveAll(game);
    expect(asked).toBe(false);
    expect(game.state.runePools.p1.energy).toBe(3);
  });
});
