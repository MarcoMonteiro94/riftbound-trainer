import { describe, expect, it } from "vitest";
import type { CardDefinition, CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  def,
  defsOf,
  makeGame,
  mightOf,
  namedIn,
  rejectionOf,
  resolveAll,
  setPool,
  type Game,
} from "./helpers";

const friendship = def("Friendship");
const target = def("Vanguard Sergeant");

const tagged = (id: string, tags: string[]): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags,
});

const birdCat = tagged("bird-cat", ["Bird", "Cat"]);
const dog = tagged("dog", ["Dog"]);
const poro = tagged("poro", ["Poro"]);
const allTags = tagged("all-tags", ["Bird", "Cat", "Dog", "Poro"]);

const defs = defsOf(friendship, target, birdCat, dog, poro, allTags);
const handId = (game: Game, defId: string) =>
  game.state.players.p1.hand.find((id) => game.state.cards[id]!.defId === defId)!;

describe("Friendship: [Reaction]. Choose a unit; give it +1 Might this turn for each Bird/Cat/Dog/Poro tag among your units.", () => {
  it("is registered with the choose and Might steps", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Friendship")).toBe(true);
    const effect = CARD_SCRIPTS["Friendship"]!.effect;
    expect(effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit" }, bind: "unit" },
        { kind: "if" },
        { kind: "if" },
        { kind: "if" },
        { kind: "if" },
      ],
    });
  });

  it("gives +4 Might this turn for the 4 distinct tags among your units", () => {
    const game = makeGame(
      {
        p1: { hand: [friendship.id], base: [birdCat.id, dog.id, poro.id, poro.id] },
        p2: { base: [target.id] },
      },
      defs,
    );
    const [enemy] = namedIn(game, "p2", "base", target.id) as [CardInstanceId];
    setPool(game, 1);
    game.play(friendship.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    answer(game, [enemy]);
    resolveAll(game);
    expect(mightOf(game, enemy)).toBe(8);
  });

  it("counts tags granted to your units", () => {
    const game = makeGame(
      {
        p1: { hand: [friendship.id], base: [birdCat.id] },
        p2: { base: [target.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", birdCat.id);
    game.edit((draft) => {
      draft.cards[unit!]!.addedTags = ["Dog", "Poro"];
    });
    const [enemy] = namedIn(game, "p2", "base", target.id) as [CardInstanceId];
    setPool(game, 1);
    game.play(friendship.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    answer(game, [enemy]);
    resolveAll(game);
    expect(mightOf(game, enemy)).toBe(8); // printed 4 + Bird/Cat/Dog/Poro.
  });

  it("does not count tags on enemy units", () => {
    const game = makeGame(
      {
        p1: { hand: [friendship.id] },
        p2: { base: [allTags.id] },
      },
      defs,
    );
    const [enemy] = namedIn(game, "p2", "base", allTags.id) as [CardInstanceId];
    setPool(game, 1);
    game.play(friendship.id);
    resolveAll(game);
    expect(mightOf(game, enemy)).toBe(2);
    expect(game.state.players.p1.hand).toHaveLength(0);
  });

  it("rejects with no unit to choose", () => {
    const game = makeGame({ p1: { hand: [friendship.id] } }, defs);
    setPool(game, 1);
    expect(rejectionOf(() => game.play(friendship.id)).code).toBe("no_legal_targets");
    expect(handId(game, friendship.id)).toBeDefined();
  });
});
