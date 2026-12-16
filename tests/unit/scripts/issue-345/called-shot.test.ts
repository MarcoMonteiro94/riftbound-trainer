import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  optionsOf,
  settle,
  type Game,
} from "./helpers";

const called = free("Called Shot");
const gust = free("Gust");
const poro = free("Daring Poro");
const incinerate = free("Incinerate");
const sergeant = free("Vanguard Sergeant");
const machete = free("Hunter's Machete");
const defs = defsOf(called, gust, poro, incinerate, sergeant, machete);

function drive(game: Game) {
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") return [(decision.options as string[])[0]!];
    if (decision.kind === "orderItems") return decision.options as string[];
    if (decision.kind === "yesNo") return true;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("Called Shot: Look at the top 2 cards. Draw one and recycle the other. [Repeat] chaos.", () => {
  it("is registered with the chaos Repeat cost and the look-2 effect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Called Shot")).toBe(true);
    expect(CARD_SCRIPTS["Called Shot"]!.keywords).toEqual([
      { id: "repeat", value: { power: ["chaos"] } },
    ]);
    expect(CARD_SCRIPTS["Called Shot"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "look", amount: 2, bind: "looked" },
        { kind: "chooseFromLooked", count: { exact: 1 } },
        { kind: "moveLooked", to: "hand" },
        { kind: "recycle" },
      ],
    });
  });

  it("draws one and recycles the other without paying Repeat", () => {
    const game = makeGame(
      {
        p1: {
          hand: [called.id],
          mainDeck: [gust.id, poro.id, incinerate.id, sergeant.id, machete.id],
        },
        p2: { mainDeck: Array<string>(5).fill(gust.id) },
      },
      defs,
    );
    const looked = game.state.players.p1.mainDeck.slice(0, 2) as string[];
    game.play(called.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect([...optionsOf(game)].sort()).toEqual([...looked].sort());
    game.decide([looked[0]!]);
    drive(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(0);
    expect(game.state.cards[game.state.players.p1.mainDeck.at(-1)!]!.defId).toBe(poro.id);
  });

  it("pays chaos to repeat and resolves the effect twice", () => {
    const game = makeGame(
      {
        p1: {
          hand: [called.id],
          mainDeck: [gust.id, poro.id, incinerate.id, sergeant.id, machete.id],
        },
        p2: { mainDeck: Array<string>(5).fill(gust.id) },
      },
      defs,
    );
    game.edit((draft) => {
      draft.runePools.p1.universal = 1;
    });
    game.play(called.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    drive(game);
    expect(game.state.runePools.p1.universal).toBe(0);
    expect(game.state.players.p1.hand).toHaveLength(2);
  });

  it("rejects the Repeat choice when chaos cannot be paid", () => {
    const game = makeGame(
      {
        p1: {
          hand: [called.id],
          mainDeck: [gust.id, poro.id, incinerate.id, sergeant.id, machete.id],
        },
        p2: { mainDeck: Array<string>(5).fill(gust.id) },
      },
      defs,
    );
    game.play(called.id);
    settle(game);
    expect(game.state.pendingDecision ?? { kind: "chooseObjects" }).not.toMatchObject({
      kind: "yesNo",
    });
    drive(game);
    expect(game.state.players.p1.hand).toHaveLength(1);
  });
});
