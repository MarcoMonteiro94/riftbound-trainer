import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  defsOf,
  free,
  makeGame,
  namedIn,
  resolveAll,
  settle,
  type Game,
} from "../lot-317/helpers";

const wheel = free("Spirit Wheel");
const cleave = free("Cleave");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(wheel, cleave, sergeant, gust);

function staged(energy = 1) {
  const game = makeGame(
    {
      p1: {
        hand: [cleave.id],
        base: [wheel.id, sergeant.id],
        mainDeck: [gust.id, gust.id],
      },
    },
    defs,
  );
  const [gear] = namedIn(game, "p1", "base", wheel.id);
  const [target] = namedIn(game, "p1", "base", sergeant.id);
  game.edit((draft) => {
    draft.runePools.p1.energy = energy;
  });
  return { game, gear: gear!, target: target! };
}

function chooseWithSpell(game: Game, target: string, seat: "p1" | "p2" = "p1") {
  const hand = game.state.players[seat].hand;
  const cardId = hand.find((id) => game.state.cards[id]!.defId === cleave.id)!;
  game.apply({ type: "playCard", seat, cardId });
  if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([target]);
  settle(game);
}

describe("Spirit Wheel: When you choose a friendly unit, you may pay 1 and exhaust this to draw 1.", () => {
  it("is registered with the targeted trigger and the optional cost", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Spirit Wheel")).toBe(true);
    expect(CARD_SCRIPTS["Spirit Wheel"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "targeted",
        player: "you",
        filter: { type: "unit", controller: "friendly" },
      },
      optional: true,
      cost: { energy: 1, exhaustSelf: true },
      effect: { kind: "draw", amount: 1 },
    });
  });

  it("paid, exhausts itself and draws 1 when you choose a friendly unit", () => {
    const { game, gear, target } = staged();
    chooseWithSpell(game, target);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, true);
    resolveAll(game);
    expect(game.state.cards[gear]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("declined, it stays ready and does not draw", () => {
    const { game, gear, target } = staged();
    chooseWithSpell(game, target);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, false);
    resolveAll(game);
    expect(game.state.cards[gear]!.exhausted).toBe(false);
    expect(game.state.runePools.p1.energy).toBe(1);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
  });

  it("without Energy, only declining is offered", () => {
    const { game, gear, target } = staged(0);
    chooseWithSpell(game, target);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "yesNo",
      seat: "p1",
      options: [false],
    });
    game.decide(false);
    resolveAll(game);
    expect(game.state.cards[gear]!.exhausted).toBe(false);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
  });

  it("does not trigger when an opponent chooses your friendly unit or you choose an enemy unit", () => {
    const theirs = makeGame(
      {
        p1: { base: [wheel.id, sergeant.id], mainDeck: [gust.id, gust.id] },
        p2: { hand: [cleave.id] },
      },
      defs,
    );
    const [target] = namedIn(theirs, "p1", "base", sergeant.id);
    theirs.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    chooseWithSpell(theirs, target!, "p2");
    expect(theirs.state.pendingDecision).toBeNull();
    resolveAll(theirs);
    expect(namedIn(theirs, "p1", "hand", gust.id)).toHaveLength(0);

    const enemy = makeGame(
      {
        p1: {
          hand: [cleave.id],
          base: [wheel.id],
          mainDeck: [gust.id, gust.id],
        },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    enemy.edit((draft) => {
      draft.runePools.p1.energy = 1;
    });
    const [enemyUnit] = namedIn(enemy, "p2", "base", sergeant.id);
    chooseWithSpell(enemy, enemyUnit!);
    expect(enemy.state.pendingDecision).toBeNull();
    resolveAll(enemy);
    expect(namedIn(enemy, "p1", "hand", gust.id)).toHaveLength(0);
  });
});
