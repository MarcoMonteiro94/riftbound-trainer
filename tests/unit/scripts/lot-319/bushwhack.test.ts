import { describe, expect, it } from "vitest";
import { HIDDEN_DEF_ID, projectState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, settle, type Game } from "./helpers";

const bushwhack = free("Bushwhack");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const shen = free("Shen - Kinkou"); // printed [Reaction]
const defs = defsOf(bushwhack, sergeant, gust, shen);

const goldTokens = (game: Game, seat: "p1" | "p2") => namedIn(game, seat, "base", "token:Gold");

describe("Bushwhack: [Hidden]. Friendly units enter ready this turn. Play a Gold gear token exhausted.", () => {
  it("is registered with Hidden, the delayed readiness and the Gold token", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Bushwhack")).toBe(true);
    expect(CARD_SCRIPTS["Bushwhack"]!.keywords).toEqual([{ id: "hidden" }]);
    expect(CARD_SCRIPTS["Bushwhack"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "createDelayed" },
        { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
      ],
    });
  });

  it("makes this turn's friendly entrants ready and plays Gold exhausted", () => {
    const game = makeGame(
      { p1: { hand: [bushwhack.id, sergeant.id], mainDeck: Array<string>(4).fill(gust.id) } },
      defs,
    );
    game.play(bushwhack.id);
    resolveAll(game);
    const gold = goldTokens(game, "p1");
    expect(gold).toHaveLength(1);
    expect(game.state.cards[gold[0]!]!.exhausted).toBe(true);
    expect(game.defs[game.state.cards[gold[0]!]!.defId]!.type).toBe("gear");
    expect(goldTokens(game, "p2")).toHaveLength(0);

    game.play(sergeant.id);
    resolveAll(game);
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    expect(game.state.cards[unit!]!.exhausted).toBe(false);
  });

  it("does not make an enemy unit entering this turn ready", () => {
    const game = makeGame(
      {
        p1: { hand: [bushwhack.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { hand: [shen.id], mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    game.play(bushwhack.id);
    resolveAll(game);
    game.edit((draft) => {
      draft.chain.priority = "p2";
    });
    game.play(shen.id, { seat: "p2" });
    resolveAll(game);
    const [enemy] = namedIn(game, "p2", "base", shen.id);
    expect(game.state.cards[enemy!]!.exhausted).toBe(true);
  });

  it("expires at the end of the turn", () => {
    const game = makeGame(
      {
        p1: {
          hand: [bushwhack.id, sergeant.id, sergeant.id],
          mainDeck: Array<string>(6).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    game.play(bushwhack.id);
    resolveAll(game);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    game.play(sergeant.id);
    resolveAll(game);
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    expect(game.state.cards[unit!]!.exhausted).toBe(true);
  });

  it("can be hidden and stays hidden from the opponent", () => {
    const game = makeGame({ p1: { hand: [bushwhack.id] }, p2: { mainDeck: [gust.id] } }, defs);
    const card = game.state.players.p1.hand[0]!;
    const field = game.state.battlefields[0]!.card;
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
      draft.runePools.p1.universal = 1;
    });
    game.apply({ type: "hide", seat: "p1", cardId: card, battlefieldId: field });
    const facedown = game.state.battlefields[0]!.facedown!;
    expect(game.state.cards[facedown]!.defId).toBe(bushwhack.id);
    const opponent = projectState(game.state, "p2");
    expect(opponent.cards[opponent.battlefields[0]!.facedown!]!.defId).toBe(HIDDEN_DEF_ID);
  });
});
