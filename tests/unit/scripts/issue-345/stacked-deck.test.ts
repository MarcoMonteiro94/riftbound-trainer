import { describe, expect, it } from "vitest";
import { projectState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, driveWith, free, makeGame, namedIn, settle, type Game } from "./helpers";

const stacked = def("Stacked Deck");
const gust = free("Gust");
const poro = free("Daring Poro");
const incinerate = free("Incinerate");
const sergeant = free("Vanguard Sergeant");
const machete = free("Hunter's Machete");
const defs = defsOf(stacked, gust, poro, incinerate, sergeant, machete);

function look(pick: (ids: readonly string[]) => readonly string[]) {
  const game = makeGame(
    {
      p1: {
        hand: [stacked.id],
        mainDeck: [gust.id, poro.id, incinerate.id, sergeant.id, machete.id],
      },
      p2: { mainDeck: Array<string>(5).fill(gust.id) },
    },
    defs,
  );
  game.edit((draft) => void (draft.runePools.p1.energy = 1));
  const looked = game.state.players.p1.mainDeck.slice(0, 3) as string[];
  game.play(stacked.id);
  settle(game);
  return { game, looked, pick };
}

function drive(game: Game, pick: (ids: readonly string[]) => readonly string[]) {
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") return [...pick(decision.options as string[])];
    if (decision.kind === "orderItems") return [...(decision.options as string[])];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("Stacked Deck: Look at the top 3 cards of your Main Deck. Put 1 into your hand and recycle the rest.", () => {
  it("is registered with the look, choose-one, draw and recycle steps", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Stacked Deck")).toBe(true);
    expect(CARD_SCRIPTS["Stacked Deck"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "look", amount: 3, bind: "looked" },
        { kind: "chooseFromLooked", count: { exact: 1 } },
        { kind: "moveLooked", to: "hand" },
        { kind: "recycle" },
      ],
    });
  });

  it("puts the chosen card into hand and recycles the other two to the bottom", () => {
    const { game, looked, pick } = look((options) => options);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      seat: "p1",
      params: { min: 1, max: 1 },
    });
    expect([...(game.state.pendingDecision!.options as string[])].sort()).toEqual(
      [...looked].sort(),
    );
    expect(() => game.decide([game.state.players.p1.mainDeck[3]!])).toThrow();
    game.decide([looked[1]!]);
    drive(game, pick);
    const [drawn] = namedIn(game, "p1", "hand", poro.id);
    expect(drawn).toBeDefined();
    expect(drawn).not.toBe(looked[1]);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "hand", incinerate.id)).toHaveLength(0);
    const deck = game.state.players.p1.mainDeck;
    expect(deck).toHaveLength(4);
    expect(deck.slice(0, 2).map((id) => game.state.cards[id]!.defId)).toEqual([
      sergeant.id,
      machete.id,
    ]);
    expect(new Set(deck.slice(2).map((id) => game.state.cards[id]!.defId))).toEqual(
      new Set([gust.id, incinerate.id]),
    );
    const view = projectState(game.state, "p2");
    expect(view.cards[drawn!]).toBeUndefined();
  });
});
