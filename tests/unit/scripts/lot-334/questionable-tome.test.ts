import { describe, expect, it } from "vitest";
import { legalIntents } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, type Game } from "./helpers";

const tome = free("Questionable Tome");
const gust = free("Gust");
const defs = defsOf(tome, gust);

function activate(game: Game, abilityId: string) {
  const [source] = namedIn(game, "p1", "base", tome.id);
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: source!,
    abilityId,
  });
}

describe("Questionable Tome: [Empower] — [E]. Disempower this, [1], [E]: Draw 1.", () => {
  it("is registered with the exhaust Empower cost and the disempower draw ability", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Questionable Tome")).toBe(true);
    expect(CARD_SCRIPTS["Questionable Tome"]!.keywords).toEqual([
      { id: "empower", value: { exhaustSelf: true } },
    ]);
    expect(CARD_SCRIPTS["Questionable Tome"]!.abilities[0]).toMatchObject({
      kind: "activated",
      cost: { disempowerSelf: true, energy: 1, exhaustSelf: true },
      effect: { kind: "draw", amount: 1 },
    });
  });

  it("exhausts to Empower, then disempowers, pays [1] and draws 1 once readied", () => {
    const game = makeGame({ p1: { base: [tome.id], mainDeck: [gust.id, gust.id] } }, defs);
    const [source] = namedIn(game, "p1", "base", tome.id);
    const empower = legalIntents(game.state, "p1", game.defs).find(
      (intent) =>
        intent.type === "activateAbility" &&
        intent.sourceId === source &&
        intent.abilityId === "kw:empower:0",
    );
    expect(empower).toBeDefined();
    game.apply(empower!);
    resolveAll(game);
    expect(game.state.cards[source!]!.empowered).toBe(true);
    expect(game.state.cards[source!]!.exhausted).toBe(true);

    expect(rejectionOf(() => activate(game, "kw:empower:0")).code).toBe("condition_not_met");

    game.edit((draft) => {
      draft.cards[source!]!.exhausted = false;
      draft.runePools.p1.energy = 1;
    });
    activate(game, "disempowerDraw");
    resolveAll(game);
    expect(game.state.cards[source!]!.empowered).toBeFalsy();
    expect(game.state.cards[source!]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("cannot disempower when it is not Empowered", () => {
    const game = makeGame({ p1: { base: [tome.id], mainDeck: [gust.id] } }, defs);
    game.edit((draft) => void (draft.runePools.p1.energy = 1));
    expect(rejectionOf(() => activate(game, "disempowerDraw")).code).toBe("cannot_pay_cost");
    expect(game.state.runePools.p1.energy).toBe(1);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
  });
});
