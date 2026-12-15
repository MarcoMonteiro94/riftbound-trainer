import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  mindRune,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const renata = free("Renata Glasc - Mastermind");
const gust = free("Gust");
const defs = defsOf(renata, gust, mindRune);

function activate(game: Game, sourceId: string, abilityId: "drawOne" | "scoreOne") {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId,
    abilityId,
  });
}

describe("Renata Glasc - Mastermind: activated abilities usable only at a battlefield.", () => {
  it("is registered with the two battlefield-only activated abilities", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Renata Glasc - Mastermind")).toBe(true);
    expect(CARD_SCRIPTS["Renata Glasc - Mastermind"]!.abilities).toMatchObject([
      {
        kind: "activated",
        cost: { energy: 1, power: ["mind"] },
        condition: { kind: "source", filter: { location: "battlefield" } },
        effect: { kind: "draw", amount: 1 },
      },
      {
        kind: "activated",
        cost: { energy: 4, power: ["mind", "mind", "mind", "mind"], exhaustSelf: true },
        condition: { kind: "source", filter: { location: "battlefield" } },
        effect: { kind: "gainPoint", amount: 1 },
      },
    ]);
  });

  it("draws 1 at a battlefield for 1 Energy and 1 Mind", () => {
    const game = makeGame(
      {
        p1: {
          base: [renata.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
      },
      defs,
    );
    const [id] = namedIn(game, "p1", "base", renata.id);
    placeAt(game, 0, "p1", [id!]);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.mind = 1;
    });
    activate(game, id!, "drawOne");
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.mind).toBe(0);
    expect(game.state.cards[id!]!.exhausted).toBe(false);
  });

  it("scores 1 point at a battlefield for 4 Energy, 4 Mind and exhaust", () => {
    const game = makeGame({ p1: { base: [renata.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", renata.id);
    placeAt(game, 0, "p1", [id!]);
    game.edit((draft) => {
      draft.runePools.p1.energy = 4;
      draft.runePools.p1.power.mind = 4;
    });
    activate(game, id!, "scoreOne");
    resolveAll(game);
    expect(game.state.players.p1.points).toBe(1);
    expect(game.state.cards[id!]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.mind).toBe(0);
    expect(rejectionOf(() => activate(game, id!, "scoreOne")).code).toBe("card_exhausted");
  });

  it("rejects both abilities at the Base and without enough Energy or Mind", () => {
    const base = makeGame({ p1: { base: [renata.id] } }, defs);
    const [id] = namedIn(base, "p1", "base", renata.id);
    base.edit((draft) => {
      draft.runePools.p1.energy = 4;
      draft.runePools.p1.power.mind = 4;
    });
    expect(rejectionOf(() => activate(base, id!, "drawOne")).code).toBe("condition_not_met");
    expect(rejectionOf(() => activate(base, id!, "scoreOne")).code).toBe("condition_not_met");

    const poor = makeGame({ p1: { base: [renata.id] } }, defs);
    const [atField] = namedIn(poor, "p1", "base", renata.id);
    placeAt(poor, 0, "p1", [atField!]);
    expect(rejectionOf(() => activate(poor, atField!, "drawOne")).code).toBe("cannot_pay_cost");
  });
});
