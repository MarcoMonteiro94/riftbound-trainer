import { describe, expect, it } from "vitest";
import { moveCard } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  chaosRune,
  defsOf,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  type Game,
} from "../lot-317/helpers";

const card = free("Last Rites");
const unit = free("Vanguard Sergeant");
const filler = free("Gust");
const defs = defsOf(card, unit, filler, chaosRune);

function optionsOf(game: Game): readonly string[] {
  const decision = game.state.pendingDecision!;
  expect(decision).toMatchObject({ kind: "chooseObjects" });
  return decision.options as readonly string[];
}

function stage(trashCount = 2) {
  const game = makeGame(
    {
      p1: {
        base: [card.id, unit.id],
        hand: Array<string>(trashCount).fill(filler.id),
        mainDeck: Array<string>(3).fill(filler.id),
      },
    },
    defs,
  );
  const [gear] = namedIn(game, "p1", "base", card.id);
  const [target] = namedIn(game, "p1", "base", unit.id);
  const hand = [...game.state.players.p1.hand];
  game.edit((draft) => {
    for (const id of hand) moveCard(draft, id, { zone: "trash", seat: "p1" });
    draft.runePools.p1.power.chaos = 1;
  });
  return { game, gear: gear!, target: target! };
}

function activate(game: Game, gear: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: gear,
    abilityId: "kw:equip:0",
  });
}

describe("Last Rites: [Equip] — :rb_rune_chaos:, Recycle 2 cards from your trash.", () => {
  it("is registered with the Equip cost of Chaos and two trashed cards", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Last Rites")).toBe(true);
    expect(CARD_SCRIPTS["Last Rites"]!.keywords).toEqual([
      {
        id: "equip",
        value: { power: ["chaos"], recycleFromTrash: { count: 2 } },
      },
    ]);
  });

  it("pays Chaos and recycles exactly 2 chosen cards from the trash to attach", () => {
    const { game, gear, target } = stage(3);
    const trash = [...game.state.players.p1.trash];
    activate(game, gear);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([...trash].sort());
    game.decide([trash[0]!, trash[1]!]);
    if (game.state.pendingDecision !== null) game.decide([target]);
    resolveAll(game);
    expect(game.state.cards[gear]!.attachedTo).toBe(target);
    expect(game.state.cards[target]!.attachments).toEqual([gear]);
    expect(game.state.runePools.p1.power.chaos).toBe(0);
    expect(game.state.players.p1.trash).toHaveLength(1);
    expect(namedIn(game, "p1", "mainDeck", filler.id)).toHaveLength(5);
  });

  it("rejects without Chaos power", () => {
    const { game, gear } = stage(2);
    game.edit((draft) => {
      draft.runePools.p1.power.chaos = 0;
    });
    expect(rejectionOf(() => activate(game, gear)).code).toBe("cannot_pay_cost");
  });

  it("rejects when the trash has fewer than 2 cards", () => {
    const { game, gear } = stage(1);
    expect(rejectionOf(() => activate(game, gear)).code).toBe("cannot_pay_cost");
  });
});
