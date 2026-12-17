import { describe, expect, it } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards/catalog";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import {
  projectState,
  type CardDefinition,
  type CardInstanceId,
  type GameState,
  type PendingDecision,
} from "@/lib/sim/engine";
import {
  createScenarioController,
  objectBounds,
  objectNoun,
  objectsPrompt,
  objectsSource,
  peekPrompt,
} from "@/lib/sim/client";
import { BASIC_RUNE_SCRIPTS } from "@/lib/sim/scripts/cards";
import { MYSTIC_PORO } from "@/lib/sim/scripts/cards/mystic-poro";
import { TRAVELING_MERCHANT } from "@/lib/sim/scripts/cards/traveling-merchant";
import { scenario } from "../scripts/harness";

/**
 * #639: the heading of a `chooseObjects` names the card and what it does
 * ("Traveling Merchant: discard 1 card"), not "Choose 1 object.".
 */

const def = (name: string): CardDefinition =>
  toCardDefinition(findCatalogCard(name)!, CARD_OVERRIDES, {});
const free = (name: string): CardDefinition => ({ ...def(name), energyCost: 0, powerCost: [] });
const poro = free("Mystic Poro");
const merchant = free("Traveling Merchant");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = Object.fromEntries([poro, merchant, sergeant, gust].map((card) => [card.id, card]));
const scripts = [...BASIC_RUNE_SCRIPTS, MYSTIC_PORO, TRAVELING_MERCHANT];

/** The heading the board shows for the decision in `view`, as the panel builds it. */
function promptOf(view: GameState, cardDefs: typeof defs): string {
  const decision = view.pendingDecision!;
  const options = decision.options.filter((option): option is string => typeof option === "string");
  return objectsPrompt(
    decision,
    objectBounds(decision),
    objectsSource(view, cardDefs, decision),
    objectNoun(view, cardDefs, options),
  );
}

/** Passes Priority until a player has to answer a decision (or the Chain is empty). */
function settle(game: ReturnType<typeof scenario>) {
  for (let guard = 0; game.state.chain.items.length > 0 && guard < 20; guard++) {
    if (game.state.pendingDecision !== null) return;
    game.passBoth();
  }
}

describe("chooseObjects prompts name the card and the action (#639)", () => {
  it("Incinerate's target on play: 'Incinerate: choose a target'", () => {
    const controller = createScenarioController("incinerate");
    const state = controller.getState();
    const card = state.players.p1.hand.find(
      (id) => controller.defs[state.cards[id]!.defId]?.name === "Incinerate",
    )!;
    const play = controller
      .legalIntents("p1")
      .find((intent) => intent.type === "playCard" && intent.cardId === card)!;
    controller.dispatch(play);
    const view = controller.getView("p1");
    expect(view.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect(promptOf(view, controller.defs)).toBe("Incinerate: choose a target");
  });

  it("the opponent's view does not learn the card being played", () => {
    const controller = createScenarioController("incinerate");
    const state = controller.getState();
    const card = state.players.p1.hand.find(
      (id) => controller.defs[state.cards[id]!.defId]?.name === "Incinerate",
    )!;
    controller.dispatch(
      controller
        .legalIntents("p1")
        .find((intent) => intent.type === "playCard" && intent.cardId === card)!,
    );
    expect(controller.getState().pendingDecision!.params.source).toBe(card);
    const theirs = controller.getView("p2").pendingDecision!;
    expect(Object.hasOwn(theirs.params, "source")).toBe(false);
  });

  it("Annie - Dark Child's trigger: 'Annie - Dark Child: ready up to 2 runes'", () => {
    const controller = createScenarioController("annie-ready-runes");
    const view = controller.getView("p1");
    expect(view.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect(promptOf(view, controller.defs)).toBe("Annie - Dark Child: ready up to 2 runes");
  });

  it("Traveling Merchant's discard: 'Traveling Merchant: discard 1 card'", () => {
    const game = scenario(
      {
        p1: {
          base: [merchant.id, sergeant.id],
          hand: [gust.id, sergeant.id],
          mainDeck: [gust.id, gust.id],
        },
      },
      defs,
      scripts,
    );
    const mover = game.state.players.p1.base[0]!;
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [mover],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect(promptOf(projectState(game.state, "p1"), defs)).toBe(
      "Traveling Merchant: discard 1 card",
    );
  });

  it("Mystic Poro's Predict: 'Mystic Poro: recycle the top card of your Main Deck?'", () => {
    const game = scenario(
      { p1: { hand: [poro.id], mainDeck: [sergeant.id, gust.id] } },
      defs,
      scripts,
    );
    game.play(poro.id);
    settle(game);
    const view = projectState(game.state, "p1");
    const decision = view.pendingDecision!;
    expect(decision).toMatchObject({ kind: "chooseObjects", params: { action: "recycle" } });
    expect(
      peekPrompt(decision, objectBounds(decision), objectsSource(view, defs, decision), "yours"),
    ).toBe("Mystic Poro: recycle the top card of your Main Deck?");
  });
});

describe("objectsPrompt wording", () => {
  const decision = (params: PendingDecision["params"], options = 3) =>
    ({
      id: "d1",
      seat: "p1",
      kind: "chooseObjects",
      options: Array.from({ length: options }, (_, index) => `c${index}`),
      params,
      resume: {},
    }) as unknown as PendingDecision;
  const prompt = (params: PendingDecision["params"], source: string | null, noun = "card") => {
    const d = decision(params);
    return objectsPrompt(d, objectBounds(d), source, noun as "card");
  };

  it("counts the objects by their type, with gear the same in the plural", () => {
    expect(prompt({ min: 2, max: 2, action: "kill" }, "Source", "unit")).toBe(
      "Source: kill 2 units",
    );
    expect(prompt({ min: 0, max: 2, action: "exhaust" }, "Source", "gear")).toBe(
      "Source: exhaust up to 2 gear",
    );
    expect(prompt({ min: 1, max: 3, action: "banish" }, "Source")).toBe(
      "Source: banish 1 to 3 cards",
    );
  });

  it("phrases the actions that are not a bare verb", () => {
    expect(prompt({ min: 1, max: 1, action: "returnToHand" }, "Gust", "unit")).toBe(
      "Gust: return 1 unit to hand",
    );
    expect(prompt({ min: 1, max: 1, action: "putInTrash" }, "Source")).toBe(
      "Source: put 1 card into the trash",
    );
  });

  it("counts targets when the action has no wording", () => {
    expect(prompt({ min: 0, max: 2, action: "deal", target: true }, "Source", "unit")).toBe(
      "Source: choose up to 2 targets",
    );
    expect(prompt({ min: 2, max: 2, target: true }, "Source")).toBe("Source: choose 2 targets");
  });

  it("is a sentence without a known source, and a plain choose without an action", () => {
    expect(prompt({ min: 1, max: 1, action: "discard" }, null)).toBe("Discard 1 card.");
    expect(prompt({ min: 1, max: 1, target: true }, null)).toBe("Choose a target.");
    expect(prompt({ min: 0, max: 2 }, null, "rune")).toBe("Choose up to 2 runes.");
  });

  it("names the objects 'card' when their types differ or one is hidden", () => {
    const view = {
      cards: {
        a: { defId: poro.id },
        b: { defId: gust.id },
        c: { defId: sergeant.id },
      } as unknown as GameState["cards"],
    };
    expect(objectNoun(view, defs, ["a", "c"])).toBe("unit");
    expect(objectNoun(view, defs, ["a", "b"])).toBe("card");
    expect(objectNoun(view, defs, ["a", "x" as CardInstanceId])).toBe("card");
  });

  it("asks a Predict of several cards as a phrase", () => {
    const d = decision({ min: 0, max: 3, action: "recycle" });
    expect(peekPrompt(d, objectBounds(d), "Source", "yours")).toBe(
      "Source: recycle any of the top 3 cards of your Main Deck",
    );
    const plain = decision({ min: 1, max: 1 });
    expect(peekPrompt(plain, objectBounds(plain), "Stacked Deck", "yours")).toBeNull();
  });
});
