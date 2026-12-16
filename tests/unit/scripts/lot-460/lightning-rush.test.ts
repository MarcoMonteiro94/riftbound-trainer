import { describe, expect, it } from "vitest";
import { hashState, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, free, makeGame, namedIn, type Game } from "./helpers";

const rush = free("Lightning Rush");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(rush, poro, sergeant, gust);

function stage(deck: readonly string[]) {
  const game = makeGame(
    { p1: { hand: [rush.id], mainDeck: deck }, p2: { mainDeck: Array<string>(5).fill(gust.id) } },
    defs,
  );
  game.edit((draft) => void (draft.runePools.p1.energy = 1));
  return game;
}

function playRush(
  game: Game,
  pick?: (options: readonly CardInstanceId[]) => CardInstanceId | null,
) {
  game.play(rush.id);
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") {
      const options = decision.options as readonly CardInstanceId[];
      const chosen = pick ? pick(options) : options[0]!;
      return chosen === null ? [] : [chosen];
    }
    if (decision.kind === "orderItems") return decision.options as string[];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("Lightning Rush: look at the top 3, may draw one, put the rest into the trash; Flow.", () => {
  it("is registered with Flow and the look/choose/move-to-trash steps", () => {
    expect(CARD_SCRIPTS["Lightning Rush"]!.keywords).toEqual([
      { id: "flow", value: { energy: 2, power: ["A"] } },
    ]);
    expect(CARD_SCRIPTS["Lightning Rush"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "look", amount: 3, bind: "looked" },
        { kind: "chooseFromLooked", count: { upTo: 1 }, bind: "chosen" },
        { kind: "moveLooked", to: "hand" },
        { kind: "moveLooked", to: "trash" },
      ],
    });
  });

  it("draws the chosen card and puts the other looked cards into the trash", () => {
    const game = stage([poro.id, gust.id, sergeant.id, gust.id, gust.id]);
    playRush(
      game,
      (options) => options.find((id) => game.state.cards[id]!.defId === gust.id) ?? null,
    );
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", sergeant.id)).toHaveLength(1);
    expect(game.state.players.p1.mainDeck).toHaveLength(2);
    expect(namedIn(game, "p1", "trash", rush.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", gust.id)).toHaveLength(0);
  });

  it("may choose no card: puts all looked cards into the trash", () => {
    const game = stage([poro.id, gust.id, sergeant.id, gust.id, gust.id]);
    playRush(game, () => null);
    expect(game.state.players.p1.hand).toHaveLength(0);
    expect(game.state.players.p1.trash).toHaveLength(4);
    expect(game.state.players.p1.mainDeck).toHaveLength(2);
  });

  it("moves exactly the remaining looked cards when the deck has fewer than 3 cards, without burning out", () => {
    const game = stage([poro.id, gust.id]);
    playRush(
      game,
      (options) => options.find((id) => game.state.cards[id]!.defId === poro.id) ?? null,
    );
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", gust.id)).toHaveLength(1);
    expect(game.state.players.p1.mainDeck).toHaveLength(0);
    expect(game.state.players.p1.points).toBe(0);
    expect(game.state.status.kind).toBe("playing");
  });

  it("is deterministic across replays", () => {
    const run = () => {
      const game = stage([poro.id, gust.id, sergeant.id, gust.id, gust.id]);
      playRush(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
