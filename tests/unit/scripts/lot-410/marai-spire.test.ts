import { describe, expect, it } from "vitest";
import { legalIntents, type CardInstanceId, type IntentInput } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, resolveAll, type Game } from "./helpers";

const spire = def("Marai Spire");
const call = def("Desert's Call");
const filler = free("Gust");
const defs = defsOf(spire, call, filler);

function setField(game: Game, controller: "p1" | "p2" | null) {
  const card = game.state.battlefields[0]!.card;
  game.edit((draft) => {
    draft.cards[card]!.defId = spire.id;
    draft.battlefields[0]!.controller = controller;
  });
}

function playCall(controller: "p1" | "p2" | null, energy: number) {
  const game = makeGame(
    {
      p1: {
        hand: [call.id],
        mainDeck: Array<string>(6).fill(filler.id),
      },
      p2: { mainDeck: Array<string>(6).fill(filler.id) },
    },
    defs,
  );
  setField(game, controller);
  game.edit((draft) => {
    draft.runePools.p1.energy = energy;
  });
  return game;
}

function tokens(game: Game): CardInstanceId[] {
  return game.state.players.p1.base.filter(
    (id) =>
      game.state.cards[id]!.token === true && game.state.cards[id]!.defId === "token:Sand Soldier",
  );
}

function yesOffer(game: Game): Extract<IntentInput, { type: "decide" }> | undefined {
  return legalIntents(game.state, "p1", game.defs).find(
    (intent): intent is Extract<IntentInput, { type: "decide" }> =>
      intent.type === "decide" && intent.answer === true,
  );
}

/** Settles the chain, sending each token a Location is asked for (#1389) to the Base. */
function tokensToBase(game: Parameters<typeof resolveAll>[0]) {
  for (let guard = 0; guard < 20; guard += 1) {
    if (game.state.pendingDecision?.kind === "chooseLocation") game.decide("base");
    else if (game.state.chain.items.length > 0) game.passBoth();
    else break;
  }
  resolveAll(game);
}

describe("Marai Spire: friendly [Repeat] costs cost [1] less.", () => {
  it("is registered with a modifyCost applying only to Repeat costs", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Marai Spire")).toBe(true);
    expect(CARD_SCRIPTS["Marai Spire"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: { kind: "modifyCost", appliesTo: "repeat", discount: { amount: 1 } },
        },
      ],
    });
  });

  it("discounts the Repeat cost by [1], not the spell's own cost", () => {
    // Base cost 2; Repeat costs 2 and costs 1 less: total 3.
    const game = playCall("p1", 3);
    game.play(call.id);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "yesNo",
      params: { keyword: "repeat", cost: { energy: 3, power: [] } },
    });
    game.apply(yesOffer(game)!);
    tokensToBase(game);
    expect(tokens(game)).toHaveLength(2);
    expect(game.state.runePools.p1.energy).toBe(0);

    // Without the discount the Repeat could not be paid with 3 (base 2 + Repeat 2).
    const broke = playCall("p1", 2);
    broke.play(call.id);
    tokensToBase(broke);
    expect(tokens(broke)).toHaveLength(1);
  });

  it("does not discount when the battlefield is uncontrolled or controlled by the opponent", () => {
    for (const controller of [null, "p2"] as const) {
      const game = playCall(controller, 3);
      game.play(call.id);
      expect(game.state.pendingDecision).toBeNull();
      resolveAll(game);
      expect(tokens(game)).toHaveLength(1);
    }
  });

  it("is deterministic", () => {
    const run = () => {
      const game = playCall("p1", 3);
      game.play(call.id);
      game.apply(yesOffer(game)!);
      tokensToBase(game);
      return JSON.stringify(game.state);
    };
    expect(run()).toBe(run());
  });
});
