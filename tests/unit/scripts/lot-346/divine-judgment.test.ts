import { describe, expect, it } from "vitest";
import { HIDDEN_DEF_ID, projectState, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  resolveAll,
  type Decision,
  type Game,
} from "./helpers";

const judgment = free("Divine Judgment");
const unit = free("Vanguard Sergeant");
const gear = free("Brutalizer");
const rune = free("Fury Rune");
const gust = free("Gust");
const defs = defsOf(judgment, unit, gear, rune, gust);

function staged() {
  return makeGame(
    {
      p1: {
        hand: [judgment.id, gust.id, gust.id, gust.id],
        base: [unit.id, unit.id, unit.id, gear.id, gear.id, rune.id, rune.id, rune.id],
        runeDeck: [rune.id, rune.id],
        mainDeck: [gust.id, gust.id],
      },
      p2: {
        hand: [gust.id, gust.id, gust.id],
        base: [unit.id, unit.id, unit.id, gear.id, rune.id, rune.id],
        runeDeck: [rune.id, rune.id],
        mainDeck: [gust.id, gust.id],
      },
    },
    defs,
  );
}

/** Answers every pending decision: chooseObjects takes the `min`, orderItems keeps its order. */
function drive(game: Game, onDecision?: (decision: Decision) => void) {
  for (let guard = 0; guard < 80; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      onDecision?.(decision);
      if (decision.kind === "chooseObjects") {
        const min = (decision.params?.min as number | undefined) ?? 1;
        game.decide((decision.options as readonly CardInstanceId[]).slice(0, min));
      } else if (decision.kind === "orderItems") {
        game.decide([...(decision.options as readonly CardInstanceId[])]);
      } else if (decision.kind === "chooseTopOrBottom") {
        game.decide("Top");
      } else {
        throw new Error(`Unexpected decision ${decision.kind}`);
      }
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return;
  }
  throw new Error("The chain did not settle");
}

describe("Divine Judgment: Each player chooses 2 units, 2 gear, 2 runes, and 2 cards in their hands. Recycle the rest.", () => {
  it("is registered with each player choosing the four kinds and recycling the rest", () => {
    expect(CARD_SCRIPTS["Divine Judgment"]!.effect).toMatchObject({
      kind: "eachPlayer",
      step: { kind: "sequence" },
    });
    const steps = (
      CARD_SCRIPTS["Divine Judgment"]!.effect as unknown as { step: { steps: { kind: string }[] } }
    ).step.steps;
    expect(steps.filter((step) => step.kind === "choose")).toHaveLength(4);
    expect(steps.filter((step) => step.kind === "recycle")).toHaveLength(1);
  });

  it("offers only each player's own objects and recycles the unchosen ones", () => {
    const game = staged();
    const p1Units = namedIn(game, "p1", "base", unit.id);
    const p1Gears = namedIn(game, "p1", "base", gear.id);
    const p1Runes = namedIn(game, "p1", "base", rune.id);
    const p1Hand = namedIn(game, "p1", "hand", gust.id);
    const p2Units = namedIn(game, "p2", "base", unit.id);
    const p2Hand = namedIn(game, "p2", "hand", gust.id);

    game.play(judgment.id);
    const chooses: { seat: string; options: readonly CardInstanceId[]; min: number }[] = [];
    let hiddenOpponentOptions: boolean | null = null;
    drive(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const options = [...optionsOf(game)];
        chooses.push({ seat: decision.seat, options, min: decision.params?.min as number });
        if (decision.seat === "p2") {
          const view = projectState(game.state, "p1");
          hiddenOpponentOptions =
            view.pendingDecision?.options?.every((value) => value === null) ?? false;
        }
      }
    });

    // p1 chooses units, runes and hand (gear is 2 of 2, automatic); p2 units and hand.
    expect(chooses.map(({ seat, min }) => ({ seat, min }))).toEqual([
      { seat: "p1", min: 2 },
      { seat: "p1", min: 2 },
      { seat: "p1", min: 2 },
      { seat: "p2", min: 2 },
      { seat: "p2", min: 2 },
    ]);
    expect([...chooses[0]!.options].sort()).toEqual([...p1Units].sort());
    expect([...chooses[1]!.options].sort()).toEqual([...p1Runes].sort());
    expect([...chooses[2]!.options].sort()).toEqual([...p1Hand].sort());
    expect([...chooses[3]!.options].sort()).toEqual([...p2Units].sort());
    expect([...chooses[4]!.options].sort()).toEqual([...p2Hand].sort());
    expect(hiddenOpponentOptions).toBe(true);

    expect(namedIn(game, "p1", "base", unit.id)).toEqual([p1Units[0]!, p1Units[1]!]);
    expect(namedIn(game, "p1", "base", gear.id)).toEqual(p1Gears);
    expect(namedIn(game, "p1", "base", rune.id)).toEqual([p1Runes[0]!, p1Runes[1]!]);
    expect(namedIn(game, "p1", "hand", gust.id)).toEqual([p1Hand[0]!, p1Hand[1]!]);
    expect(namedIn(game, "p1", "runeDeck", rune.id)).toHaveLength(3);
    expect(namedIn(game, "p1", "mainDeck", gust.id)).toHaveLength(3);
    expect(namedIn(game, "p2", "base", unit.id)).toEqual([p2Units[0]!, p2Units[1]!]);
    expect(namedIn(game, "p2", "base", gear.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", rune.id)).toHaveLength(2);
    expect(namedIn(game, "p2", "hand", gust.id)).toEqual([p2Hand[0]!, p2Hand[1]!]);
    expect(namedIn(game, "p2", "mainDeck", gust.id)).toHaveLength(3);

    const hidden = projectState(game.state, "p1");
    for (const id of hidden.players.p2.hand) {
      expect(hidden.cards[id]?.defId).toBe(HIDDEN_DEF_ID);
    }
  });

  it("keeps everything when a player has fewer than two of a kind", () => {
    const game = makeGame(
      {
        p1: { hand: [judgment.id], base: [unit.id, gear.id] },
        p2: { hand: [gust.id], base: [unit.id, rune.id] },
      },
      defs,
    );
    game.play(judgment.id);
    drive(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(namedIn(game, "p1", "base", unit.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", gear.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", unit.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", rune.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "hand", gust.id)).toHaveLength(1);
  });

  it("asks each owner for the order of two or more cards recycled", () => {
    const game = makeGame(
      {
        p1: {
          hand: [judgment.id],
          base: [unit.id, unit.id, unit.id, unit.id],
          mainDeck: [gust.id],
        },
        p2: { mainDeck: [gust.id] },
      },
      defs,
    );
    const units = namedIn(game, "p1", "base", unit.id);
    const orders: string[][] = [];
    game.play(judgment.id);
    drive(game, (decision) => {
      if (decision.kind === "orderItems") {
        expect(decision.seat).toBe("p1");
        orders.push([...(decision.options as readonly string[])]);
      }
    });
    expect(orders).toHaveLength(1);
    expect([...orders[0]!].sort()).toEqual([units[2]!, units[3]!].sort());
    expect(namedIn(game, "p1", "mainDeck", unit.id)).toHaveLength(2);
    resolveAll(game);
  });
});
