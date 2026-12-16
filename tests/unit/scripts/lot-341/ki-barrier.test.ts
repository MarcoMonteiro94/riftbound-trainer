import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const barrier = free("Ki Barrier");
const incinerate = free("Incinerate");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(barrier, incinerate, sergeant, poro);

function castAt(game: Game, spellDefId: string, targetId: string) {
  game.play(spellDefId);
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") return [targetId as never];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("Ki Barrier: [Reaction]. Choose a unit. Prevent the next 7 damage that would be dealt to it this turn.", () => {
  it("is registered with the Reaction timing and choose + prevent steps", () => {
    expect(CARD_SCRIPTS["Ki Barrier"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
        { kind: "prevent", target: { bound: "unit" }, amount: 7, duration: "thisTurn" },
      ],
    });
  });

  it("prevents the next 7 damage this turn and lets the excess through", () => {
    const game = makeGame(
      {
        p1: {
          hand: [barrier.id, ...Array<string>(4).fill(incinerate.id)],
          base: [sergeant.id],
        },
        p2: { base: [poro.id] },
      },
      defs,
    );
    const [target] = namedIn(game, "p1", "base", sergeant.id);
    placeAt(game, 0, "p1", [target!]);
    game.play(barrier.id);
    game.decide([target!]);
    resolveAll(game);

    const damage: number[] = [];
    for (let hit = 0; hit < 4; hit += 1) {
      castAt(game, incinerate.id, target!);
      resolveAll(game);
      damage.push(game.state.cards[target!]!.damage);
    }
    expect(damage).toEqual([0, 0, 0, 1]);
  });

  it("rejects when there is no unit to choose", () => {
    const game = makeGame({ p1: { hand: [barrier.id] } }, defs);
    expect(rejectionOf(() => game.play(barrier.id)).code).toBe("no_legal_targets");
  });

  it("is played as a Reaction in response to an enemy spell", () => {
    const game = makeGame(
      {
        p1: { hand: [barrier.id], base: [sergeant.id] },
        p2: { hand: [incinerate.id] },
      },
      defs,
    );
    const [target] = namedIn(game, "p1", "base", sergeant.id);
    placeAt(game, 0, "p1", [target!]);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    game.play(incinerate.id, { seat: "p2" });
    game.apply({ type: "passPriority", seat: "p2" });
    game.play(barrier.id, { seat: "p1" });
    resolveAll(game);
    expect(game.state.cards[target!]!.damage).toBe(0);
    expect(namedIn(game, "p1", "trash", barrier.id)).toHaveLength(1);
  });
});
