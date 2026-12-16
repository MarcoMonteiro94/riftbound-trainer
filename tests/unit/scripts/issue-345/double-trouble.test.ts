import { describe, expect, it } from "vitest";
import type { CardInstanceId } from "@/lib/sim/engine";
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

const trouble = free("Double Trouble");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(trouble, poro, sergeant, gust);

function drive(game: Game, pick: (ids: readonly string[]) => readonly string[]) {
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") return [...pick(decision.options as string[])];
    if (decision.kind === "orderItems") return decision.options as string[];
    if (decision.kind === "yesNo") return true;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("Double Trouble: Look at top 3; may reveal a unit and draw it; recycle the rest. [Repeat] 2.", () => {
  it("is registered with Repeat [2] and the look-unit effect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Double Trouble")).toBe(true);
    expect(CARD_SCRIPTS["Double Trouble"]!.keywords).toEqual([
      { id: "repeat", value: { energy: 2 } },
    ]);
    expect(CARD_SCRIPTS["Double Trouble"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "look", amount: 3, bind: "looked" },
        { kind: "chooseFromLooked", filter: { type: "unit" }, count: { upTo: 1 } },
        { kind: "moveLooked", to: "hand", reveal: true },
        { kind: "recycle" },
      ],
    });
  });

  it("offers only units among the top 3 and recycles the rest", () => {
    const game = makeGame(
      {
        p1: {
          hand: [trouble.id],
          mainDeck: [gust.id, poro.id, sergeant.id, gust.id, gust.id],
        },
        p2: { mainDeck: Array<string>(5).fill(gust.id) },
      },
      defs,
    );
    const looked = game.state.players.p1.mainDeck.slice(0, 3) as readonly CardInstanceId[];
    const lookedDefs = looked.map((id) => game.state.cards[id]!.defId);
    game.play(trouble.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      params: { min: 0, max: 1 },
    });
    const options = optionsOf(game) as readonly CardInstanceId[];
    expect(options.map((id) => game.state.cards[id]!.defId).sort()).toEqual(
      [poro.id, sergeant.id].sort(),
    );
    game.decide([options.find((id) => game.state.cards[id]!.defId === poro.id)!]);
    drive(game, (ids) => ids);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", sergeant.id)).toHaveLength(0);
    expect(game.state.players.p1.mainDeck).toHaveLength(4);
    const recycled = game.state.players.p1.mainDeck
      .slice(2)
      .map((id) => game.state.cards[id]!.defId);
    expect(new Set(recycled)).toEqual(new Set(lookedDefs.filter((defId) => defId !== poro.id)));
  });

  it("may decline to reveal, recycling all three", () => {
    const game = makeGame(
      {
        p1: {
          hand: [trouble.id],
          mainDeck: [poro.id, sergeant.id, poro.id, gust.id, gust.id],
        },
        p2: { mainDeck: Array<string>(5).fill(gust.id) },
      },
      defs,
    );
    game.play(trouble.id);
    settle(game);
    drive(game, () => []);
    expect(game.state.players.p1.hand).toHaveLength(0);
    expect(game.state.players.p1.mainDeck).toHaveLength(5);
  });

  it("paying Repeat [2] resolves the effect twice", () => {
    const game = makeGame(
      {
        p1: {
          hand: [trouble.id],
          mainDeck: [poro.id, poro.id, poro.id, gust.id, gust.id, poro.id],
        },
        p2: { mainDeck: Array<string>(5).fill(gust.id) },
      },
      defs,
    );
    game.edit((draft) => void (draft.runePools.p1.energy = 2));
    game.play(trouble.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    drive(game, (ids) => [ids[0]!]);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(2);
  });
});
