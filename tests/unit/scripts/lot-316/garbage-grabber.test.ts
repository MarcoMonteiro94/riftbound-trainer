import { describe, expect, it } from "vitest";
import type { CardInstanceId } from "@/lib/sim/engine";
import { findCatalogCard, hasRulesScript, cardRulesSupport } from "@/lib/sim/cards";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  toTrash,
  trashOf,
} from "./helpers";

const garbage = def("Garbage Grabber");
const filler = free("Pit Crew");
const defs = defsOf(garbage, filler, def("Mind Rune"));

function named(
  game: ReturnType<typeof makeGame>,
  seat: "p1" | "p2",
  zone: "base" | "hand" | "trash" | "mainDeck",
  defId: string,
) {
  return namedIn(game, seat, zone, defId);
}

function activate(game: ReturnType<typeof makeGame>, source: CardInstanceId) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: source,
    abilityId: "recycleDraw",
  });
}

describe("Garbage Grabber: Recycle 3 from your trash, [1], [E]: Draw 1.", () => {
  it("is registered as Trainer-ready", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, garbage.name)).toBe(true);
    expect(hasRulesScript(garbage.name)).toBe(true);
    expect(cardRulesSupport(findCatalogCard(garbage.name)!)).toBe(true);
  });

  it("recycles 3 chosen cards, pays [1] and [E], then draws 1", () => {
    const game = makeGame(
      {
        p1: {
          base: [garbage.id],
          hand: [filler.id, filler.id, filler.id, filler.id],
          mainDeck: [filler.id, filler.id],
        },
      },
      defs,
    );
    const [source] = named(game, "p1", "base", garbage.id);
    const trashCards = named(game, "p1", "hand", filler.id).map((id) => toTrash(game, id, "p1"));
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
    });

    activate(game, source!);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      seat: "p1",
      params: { min: 3, max: 3 },
    });
    expect(game.state.pendingDecision!.options).toEqual(trashCards);

    const chosen = trashCards.slice(0, 3);
    const decided = answer(game, chosen);
    expect(decided.events).toContainEqual({ kind: "recycled", seat: "p1", count: 3 });
    expect(trashOf(game, "p1")).toEqual([trashCards[3]]);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.cards[source!]!.exhausted).toBe(true);
    expect(game.state.players.p1.mainDeck).toHaveLength(5);
    expect(game.state.players.p1.hand).toHaveLength(0);

    resolveAll(game);
    expect(game.state.players.p1.hand).toHaveLength(1);
    expect(game.state.players.p1.mainDeck).toHaveLength(4);
  });

  it("rejects the activation with fewer than 3 cards in the trash", () => {
    const game = makeGame({ p1: { base: [garbage.id], hand: [filler.id, filler.id] } }, defs);
    const [source] = named(game, "p1", "base", garbage.id);
    for (const id of named(game, "p1", "hand", filler.id)) toTrash(game, id, "p1");
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
    });
    expect(rejectionOf(() => activate(game, source!)).code).toBe("cannot_pay_cost");
  });
});
