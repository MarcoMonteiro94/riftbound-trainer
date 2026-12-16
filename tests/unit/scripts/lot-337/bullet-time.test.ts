import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, free, makeGame, namedIn, placeAt, setPool, type Game } from "./helpers";

const bullet = free("Bullet Time");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(bullet, poro, sergeant);

function stage() {
  const game = makeGame(
    {
      p1: { hand: [bullet.id], base: [poro.id] },
      p2: { base: [sergeant.id, sergeant.id] },
    },
    defs,
  );
  const [enemyA, enemyB] = namedIn(game, "p2", "base", sergeant.id);
  const [friendly] = namedIn(game, "p1", "base", poro.id);
  placeAt(game, 0, "p2", [enemyA!, friendly!]);
  placeAt(game, 1, "p2", [enemyB!]);
  const fieldA = game.state.battlefields[0]!.card;
  setPool(game, 2, { fury: 1 });
  game.edit((draft) => {
    draft.runePools.p1.universal = 1;
  });
  return { game, fieldA, enemyA: enemyA!, enemyB: enemyB!, friendly: friendly! };
}

function playFor(game: Game, field: string, amount: number) {
  game.play(bullet.id);
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") return [field];
    if (decision.kind === "chooseNumber") return amount;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("Bullet Time: [Action]. Pay any amount of [rainbow] to deal that much damage to all enemy units at a battlefield.", () => {
  it("asks how much Power to pay and deals that much to every enemy unit at the chosen battlefield", () => {
    const { game, fieldA, enemyA, enemyB, friendly } = stage();
    expect(CARD_SCRIPTS["Bullet Time"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "battlefield" }, bind: "field" },
        {
          kind: "payToDo",
          cost: { payAny: { of: "power", bind: "paid" } },
          step: { kind: "deal", amount: { bound: "paid" } },
        },
      ],
    });
    game.play(bullet.id);
    const asked = driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [fieldA];
      if (decision.kind === "chooseNumber") {
        expect(decision.options).toEqual([0, 1, 2]);
        return 2;
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    void asked;
    expect(game.state.cards[enemyA]!.damage).toBe(2);
    expect(game.state.cards[friendly]!.damage).toBe(0);
    expect(game.state.cards[enemyB]!.damage).toBe(0);
    expect(game.state.runePools.p1).toMatchObject({
      energy: 2,
      power: { fury: 0 },
      universal: 0,
    });
  });

  it("may pay 0 and deals no damage, keeping the Power in the pool", () => {
    const { game, fieldA, enemyA } = stage();
    playFor(game, fieldA, 0);
    expect(game.state.cards[enemyA]!.damage).toBe(0);
    expect(game.state.runePools.p1.power.fury).toBe(1);
    expect(game.state.runePools.p1.universal).toBe(1);
  });

  it("counts Power from any domain and universal Power together (max 1 + 1)", () => {
    const { game, fieldA } = stage();
    game.edit((draft) => {
      draft.runePools.p1.power.body = 1;
    });
    game.play(bullet.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [fieldA];
      if (decision.kind === "chooseNumber") {
        expect(decision.options).toEqual([0, 1, 2, 3]);
        return 0;
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.runePools.p1).toMatchObject({
      power: { fury: 1, body: 1 },
      universal: 1,
    });
  });
});
