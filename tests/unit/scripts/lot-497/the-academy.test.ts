import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  becomeField,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const academy = free("The Academy");
const incinerate = def("Incinerate");
const sergeant = def("Vanguard Sergeant");
const gust = free("Gust");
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
const defs = defsOf(academy, incinerate, sergeant, gust, dummy);

function hold(): Game {
  const game = makeGame(
    {
      p1: {
        base: [sergeant.id],
        hand: [incinerate.id],
        mainDeck: Array<string>(6).fill(gust.id),
      },
      p2: {
        base: [dummy.id],
        mainDeck: Array<string>(6).fill(gust.id),
      },
    },
    defs,
  );
  becomeField(game, 0, "The Academy", "p1");
  const [mine] = namedIn(game, "p1", "base", sergeant.id);
  placeAt(game, 0, "p1", [mine!]);
  game.apply({ type: "endTurn", seat: "p1" });
  settle(game);
  game.apply({ type: "endTurn", seat: "p2" });
  settle(game);
  resolveAll(game);
  return game;
}

function playIncinerate(game: Game, target: string, takeRepeat: boolean) {
  game.edit((draft) => {
    draft.runePools.p1.energy = 4;
  });
  game.play(incinerate.id);
  for (let guard = 0; guard < 40; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision === null) {
      if (game.state.chain.items.length === 0) break;
      game.passBoth();
      continue;
    }
    if (decision.kind === "chooseObjects") {
      const options = decision.options as readonly string[];
      expect(options).toContain(target);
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

describe("The Academy: When you hold here, give your next spell this turn [Repeat] equal to its base cost.", () => {
  it("is registered with the Hold trigger and the once Delayed Passive granting Repeat", () => {
    expect(CARD_SCRIPTS["The Academy"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "hold", player: "you", here: true },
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

  it("gives the next spell [Repeat] equal to its base cost after holding here", () => {
    const game = hold();
    const [dummyId] = namedIn(game, "p2", "base", dummy.id);
    placeAt(game, 0, "p1", [dummyId!]);
    playIncinerate(game, dummyId!, true);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.cards[dummyId!]!.damage).toBe(4);
  });

  it("does not grant Repeat without holding here", () => {
    const game = makeGame(
      {
        p1: { hand: [incinerate.id], mainDeck: Array<string>(6).fill(gust.id) },
        p2: { base: [dummy.id], mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    const [target] = namedIn(game, "p2", "base", dummy.id);
    placeAt(game, 0, "p1", [target!]);
    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
    });
    game.play(incinerate.id);
    for (let guard = 0; guard < 10; guard += 1) {
      const decision = game.state.pendingDecision;
      if (decision === null) break;
      if (decision.kind === "chooseObjects") {
        game.decide([target!]);
        continue;
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    }
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.cards[target!]!.damage).toBe(2);
  });
});
