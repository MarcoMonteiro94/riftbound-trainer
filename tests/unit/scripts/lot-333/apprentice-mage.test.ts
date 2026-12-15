import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, legalIntents } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const mage = free("Apprentice Mage");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const gust = free("Gust");
const defs = defsOf(mage, sergeant, poro, gust);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function activate(game: Game, sourceId: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId,
    abilityId: "kw:empower:0",
  });
}

function empower(game: Game, sourceId: string) {
  const intent = legalIntents(game.state, "p1", game.defs).find(
    (candidate) =>
      candidate.type === "activateAbility" &&
      candidate.sourceId === sourceId &&
      candidate.abilityId === "kw:empower:0",
  );
  expect(intent).toBeDefined();
  return game.apply(intent!);
}

describe("Apprentice Mage: [Empower] [2]. When I become [Empowered], [Predict 2]. [Empowered][>] I have +1 Might.", () => {
  it("is registered with Empower [2], the became-Empowered Predict 2 and +1 Might", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Apprentice Mage")).toBe(true);
    expect(CARD_SCRIPTS["Apprentice Mage"]!.keywords).toMatchObject([
      { id: "empower", value: { energy: 2 } },
      { id: "empowered" },
    ]);
    expect(CARD_SCRIPTS["Apprentice Mage"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "becameEmpowered", filter: { self: true } },
      effect: { kind: "predict", amount: 2 },
    });
  });

  it("predicts 2 when it becomes Empowered and gives +1 Might", () => {
    const game = makeGame(
      {
        p1: {
          base: [mage.id],
          mainDeck: [sergeant.id, poro.id, gust.id, gust.id],
        },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", mage.id);
    const [top, second] = game.state.players.p1.mainDeck;
    expect(mightOf(game, unit!)).toBe(3);
    game.edit((draft) => void (draft.runePools.p1.energy = 2));
    let predicted: readonly string[] = [];
    empower(game, unit!);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        predicted = decision.options as readonly string[];
        return [];
      }
      if (decision.kind === "orderItems") return decision.options as string[];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(predicted).toHaveLength(2);
    expect([...predicted].sort()).toEqual([top, second].sort());
    expect(game.state.cards[unit!]!.empowered).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(mightOf(game, unit!)).toBe(4);
  });

  it("cannot be Empowered without 2 Energy or twice", () => {
    const game = makeGame({ p1: { base: [mage.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", mage.id);
    game.edit((draft) => void (draft.runePools.p1.energy = 1));
    expect(rejectionOf(() => activate(game, unit!)).code).toBe("cannot_pay_cost");
    game.edit((draft) => void (draft.runePools.p1.energy = 5));
    empower(game, unit!);
    resolveAll(game);
    expect(rejectionOf(() => activate(game, unit!)).code).toBe("condition_not_met");
  });
});
