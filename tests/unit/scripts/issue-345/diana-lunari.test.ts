import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  becomeField,
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  placeAt,
  settle,
  type Game,
} from "./helpers";

const diana = free("Diana - Lunari");
const attacker = free("Vanguard Sergeant");
const defender = free("Daring Poro");
const gust = free("Gust");
const poro = free("Daring Poro");
const defs = defsOf(diana, attacker, defender, gust, poro);

function showdown(deck: readonly string[], energy = 1) {
  const game = makeGame(
    {
      p1: { base: [diana.id], mainDeck: deck },
      p2: { base: [defender.id], mainDeck: Array<string>(5).fill(gust.id) },
    },
    defs,
  );
  becomeField(game, 0, "Vanguard Sergeant", "p2");
  const [mine] = namedIn(game, "p1", "base", diana.id);
  const [theirs] = namedIn(game, "p2", "base", defender.id);
  placeAt(game, 0, "p2", [theirs!]);
  game.edit((draft) => void (draft.runePools.p1.energy = energy));
  attack(game, [mine!], 0);
  settle(game);
  return game;
}

function drivePredict(game: Game, recycle: (options: readonly string[]) => readonly string[]) {
  driveWith(game, (decision) => {
    if (decision.kind === "yesNo") return true;
    if (decision.kind === "chooseObjects") {
      const options = decision.options as string[];
      // The first chooseObjects is Predict's; only recycle what the callback names.
      return [...recycle(options)];
    }
    if (decision.kind === "orderItems") return decision.options as string[];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("Diana - Lunari: When a showdown begins here, may pay [1] to Predict, reveal top card and draw it if a spell.", () => {
  it("is registered with the showdown-here trigger, optional cost, predict and spell condition", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Diana - Lunari")).toBe(true);
    expect(CARD_SCRIPTS["Diana - Lunari"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "showdownStarted", here: true },
      optional: true,
      cost: { energy: 1 },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "predict", amount: 1 },
          { kind: "reveal", amount: 1, bind: "revealed" },
          { kind: "chooseFromLooked", filter: { type: "spell" }, count: { exact: 1 } },
          { kind: "moveLooked", to: "hand" },
        ],
      },
    });
  });

  it("declining the cost draws nothing", () => {
    const game = showdown([gust.id, poro.id, poro.id, gust.id, gust.id]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    game.decide(false);
    drivePredict(game, () => []);
    expect(game.state.runePools.p1.energy).toBe(1);
    expect(game.state.players.p1.hand).toHaveLength(0);
    expect(game.state.players.p1.mainDeck).toHaveLength(5);
  });

  it("keeps the predicted spell and draws it", () => {
    const game = showdown([gust.id, poro.id, poro.id, gust.id, gust.id]);
    game.decide(true);
    drivePredict(game, () => []);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(game.state.players.p1.mainDeck).toHaveLength(4);
  });

  it("recycles a non-spell with Predict and draws the next spell", () => {
    const game = showdown([poro.id, gust.id, poro.id, gust.id, gust.id]);
    game.decide(true);
    drivePredict(game, (options) => [options[0]!]);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(0);
    expect(game.state.cards[game.state.players.p1.mainDeck.at(-1)!]!.defId).toBe(poro.id);
  });

  it("leaves a revealed non-spell on top of the deck", () => {
    const game = showdown([poro.id, gust.id, poro.id, gust.id, gust.id]);
    game.decide(true);
    drivePredict(game, () => []);
    expect(game.state.players.p1.hand).toHaveLength(0);
    expect(game.state.players.p1.mainDeck).toHaveLength(5);
    expect(game.state.cards[game.state.players.p1.mainDeck[0]!]!.defId).toBe(poro.id);
  });

  it("cannot pay when there is no Energy", () => {
    const game = showdown([gust.id, poro.id, poro.id, gust.id, gust.id], 0);
    if (game.state.pendingDecision !== null) game.decide(false);
    drivePredict(game, () => []);
    expect(game.state.players.p1.hand).toHaveLength(0);
  });

  it("does not trigger when the showdown is at another battlefield", () => {
    const game = makeGame(
      {
        p1: {
          base: [diana.id, attacker.id],
          mainDeck: [gust.id, poro.id, poro.id, gust.id, gust.id],
        },
        p2: { base: [defender.id], mainDeck: Array<string>(5).fill(gust.id) },
      },
      defs,
    );
    becomeField(game, 0, "Vanguard Sergeant", "p1");
    becomeField(game, 1, "Vanguard Sergeant", "p2");
    const [dianaId] = namedIn(game, "p1", "base", diana.id);
    const [attackerId] = namedIn(game, "p1", "base", attacker.id);
    const [theirs] = namedIn(game, "p2", "base", defender.id);
    placeAt(game, 0, "p1", [dianaId!]);
    placeAt(game, 1, "p2", [theirs!]);
    game.edit((draft) => void (draft.runePools.p1.energy = 1));
    attack(game, [attackerId!], 1);
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.players.p1.hand).toHaveLength(0);
  });
});
