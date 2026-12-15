import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, drive, free, makeGame, namedIn, rejectionOf, type Game } from "./helpers";

const bloom = free("Scryer's Bloom");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const gust = free("Gust");
const defs = defsOf(bloom, sergeant, poro, gust);

function activate(game: Game, sourceId: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId,
    abilityId: "killPredictDrawXp",
  });
}

describe("Scryer's Bloom: This enters exhausted. Kill this, 1 Energy, exhaust: Predict 2, then draw 1. Gain 1 XP.", () => {
  it("is registered with the enter-exhausted replacement and activated ability", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Scryer's Bloom")).toBe(true);
    expect(CARD_SCRIPTS["Scryer's Bloom"]!.abilities).toMatchObject([
      { kind: "replacement", event: "enterBoard", filter: { self: true } },
      { kind: "activated", cost: { energy: 1, exhaustSelf: true, killSelf: true } },
    ]);
  });

  it("enters exhausted", () => {
    const game = makeGame({ p1: { hand: [bloom.id] } }, defs);
    game.play(bloom.id);
    drive(game, () => []);
    const [gear] = namedIn(game, "p1", "base", bloom.id);
    expect(game.state.cards[gear!]!.exhausted).toBe(true);
  });

  it("predicts 2, draws 1 and gains 1 XP; killing itself as a cost", () => {
    const game = makeGame(
      {
        p1: {
          base: [bloom.id],
          mainDeck: [sergeant.id, poro.id, gust.id, gust.id],
        },
      },
      defs,
    );
    const [gear] = namedIn(game, "p1", "base", bloom.id);
    const [, second] = game.state.players.p1.mainDeck.slice(0, 2);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
    });
    activate(game, gear!);
    drive(game, (decision) => {
      if (decision.kind === "chooseObjects") return [second!];
      if (decision.kind === "orderItems") return decision.options as string[];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.players.p1.xp).toBe(1);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(namedIn(game, "p1", "trash", bloom.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "mainDeck", poro.id)).toHaveLength(1);
    expect(
      game.state.players.p1.mainDeck.slice(0, 2).map((id) => game.state.cards[id]!.defId),
    ).toEqual([gust.id, gust.id]);
  });

  it("rejects without Energy or when exhausted", () => {
    const game = makeGame({ p1: { base: [bloom.id], mainDeck: [sergeant.id, poro.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", bloom.id);
    expect(rejectionOf(() => activate(game, gear!)).code).toBe("cannot_pay_cost");
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.cards[gear!]!.exhausted = true;
    });
    expect(rejectionOf(() => activate(game, gear!)).code).toBe("card_exhausted");
  });
});
