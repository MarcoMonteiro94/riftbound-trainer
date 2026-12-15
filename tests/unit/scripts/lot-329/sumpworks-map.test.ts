import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  conquerWith,
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const map = free("Sumpworks Map");
const poro = free("Daring Poro");
const gust = free("Gust");
const defs = defsOf(map, poro, gust);
const providers = DEFAULT_RULES.effectProviders;

function opponentConquer(game: Game, unit: string) {
  game.edit((draft) => {
    draft.turn.turnPlayer = "p2";
    draft.chain.priority = "p2";
  });
  game.apply({
    type: "standardMove",
    seat: "p2",
    unitIds: [unit],
    destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
  });
  game.apply({ type: "passFocus", seat: "p2" });
  game.apply({ type: "passFocus", seat: "p1" });
  driveWith(game, (decision) => {
    if (decision.kind === "orderItems") return decision.options as string[];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("Sumpworks Map: [Reaction]. [Temporary]. When an opponent scores, draw 1.", () => {
  it("is registered with Temporary, Reaction timing and the opponent-score draw", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Sumpworks Map")).toBe(true);
    expect(CARD_SCRIPTS["Sumpworks Map"]!.keywords).toEqual([{ id: "temporary" }]);
    expect(CARD_SCRIPTS["Sumpworks Map"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", player: "opponent" },
      effect: { kind: "draw", amount: 1 },
    });
    expect(free("Sumpworks Map").keywords).toContainEqual({ id: "reaction" });
  });

  it("draws 1 when an opponent scores", () => {
    const game = makeGame(
      {
        p1: { hand: [map.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { base: [poro.id], mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [unit] = namedIn(game, "p2", "base", poro.id);
    game.play(map.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
    opponentConquer(game, unit!);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("does not draw when its controller scores", () => {
    const game = makeGame(
      {
        p1: { base: [map.id, poro.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [mapId] = namedIn(game, "p1", "base", map.id);
    const [unit] = namedIn(game, "p1", "base", poro.id);
    expect(game.state.cards[mapId!]).toBeDefined();
    conquerWith(game, [unit!]);
    driveWith(game, (decision) => {
      if (decision.kind === "orderItems") return decision.options as string[];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
  });

  it("Temporary kills it at the start of its controller's next Beginning Phase", () => {
    const game = makeGame(
      {
        p1: { hand: [map.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    game.play(map.id);
    resolveAll(game);
    const [mapId] = namedIn(game, "p1", "base", map.id);
    expect(keywordsOf(game.state, game.defs, mapId!, providers)).toContainEqual({
      id: "temporary",
    });
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", map.id)).toHaveLength(1);
  });
});
