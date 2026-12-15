import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const renata = free("Renata Glasc - Industrialist");
const vanguard = free("Recruit the Vanguard");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(renata, vanguard, sergeant);

const recruits = (game: Game, seat: "p1" | "p2") => namedIn(game, seat, "base", "token:Recruit");

describe("Renata Glasc - Industrialist: Your tokens enter ready.", () => {
  it("is a printed replacement over friendly token entrances", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Renata Glasc - Industrialist")).toBe(true);
    expect(CARD_SCRIPTS["Renata Glasc - Industrialist"]!.abilities[0]).toMatchObject({
      kind: "replacement",
      event: "enterBoard",
      filter: { token: true, controller: "friendly" },
      mode: "as",
    });
  });

  it("makes your token units enter ready, not non-token units nor the opponent's tokens", () => {
    const game = makeGame(
      {
        p1: { base: [renata.id], hand: [vanguard.id, sergeant.id] },
        p2: { hand: [vanguard.id] },
      },
      defs,
    );
    game.play(vanguard.id);
    resolveAll(game);
    const tokens = recruits(game, "p1");
    expect(tokens).toHaveLength(4);
    for (const token of tokens) {
      expect(game.state.cards[token]!.exhausted).toBe(false);
    }

    game.play(sergeant.id);
    resolveAll(game);
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    expect(game.state.cards[unit!]!.exhausted).toBe(true);

    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    game.play(vanguard.id, { seat: "p2" });
    resolveAll(game);
    for (const token of recruits(game, "p2")) {
      expect(game.state.cards[token]!.exhausted).toBe(true);
    }
  });

  it("without Renata your tokens enter exhausted as printed", () => {
    const game = makeGame({ p1: { hand: [vanguard.id] } }, defs);
    game.play(vanguard.id);
    resolveAll(game);
    for (const token of recruits(game, "p1")) {
      expect(game.state.cards[token]!.exhausted).toBe(true);
    }
  });
});
