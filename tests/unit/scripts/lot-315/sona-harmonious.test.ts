import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  resolveAll,
  toBattlefield,
  type Game,
} from "./helpers";

const sona = free("Sona - Harmonious");
const rune = def("Calm Rune");
const gust = free("Gust");
const defs = defsOf(sona, rune, gust);

function endOfTurn(exhausted: number, ready = 0, atBattlefield = true) {
  const game = makeGame(
    {
      p1: {
        base: [sona.id],
        exhaustedRunes: Array<string>(exhausted).fill(rune.id),
        runes: Array<string>(ready).fill(rune.id),
        mainDeck: Array<string>(4).fill(gust.id),
      },
      p2: {
        exhaustedRunes: Array<string>(2).fill(rune.id),
        mainDeck: Array<string>(4).fill(gust.id),
      },
    },
    defs,
  );
  if (atBattlefield) {
    const [unit] = namedIn(game, "p1", "base", sona.id);
    toBattlefield(game, unit!);
  }
  game.apply({ type: "endTurn", seat: "p1" });
  return game;
}

const exhaustedRunesOf = (game: Game, seat: "p1" | "p2") =>
  game.state.players[seat].base.filter(
    (id) => game.state.cards[id]!.defId === rune.id && game.state.cards[id]!.exhausted,
  );

describe("Sona - Harmonious: At the end of your turn, if I'm at a battlefield, ready up to 4 friendly runes.", () => {
  it("is registered with the end-of-turn trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Sona - Harmonious")).toBe(true);
    expect(CARD_SCRIPTS["Sona - Harmonious"]!.abilities).toHaveLength(1);
  });

  it("readies up to 4 of its controller's exhausted runes", () => {
    const game = endOfTurn(5, 1);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      seat: "p1",
      params: { min: 0, max: 4 },
    });
    expect([...optionsOf(game)].sort()).toEqual([...exhaustedRunesOf(game, "p1")].sort());
    game.decide(optionsOf(game).slice(0, 4));
    resolveAll(game);
    expect(exhaustedRunesOf(game, "p1")).toHaveLength(1);
  });

  it("readies fewer than 4 when the player picks fewer", () => {
    const game = endOfTurn(5);
    game.decide(optionsOf(game).slice(0, 2));
    resolveAll(game);
    expect(exhaustedRunesOf(game, "p1")).toHaveLength(3);
  });

  it("does nothing when Sona is not at a battlefield", () => {
    const game = endOfTurn(3, 0, false);
    expect(game.state.pendingDecision).toBeNull();
    expect(exhaustedRunesOf(game, "p1")).toHaveLength(3);
  });

  it("does nothing when no rune is exhausted", () => {
    const game = endOfTurn(0, 4);
    expect(game.state.pendingDecision).toBeNull();
    expect(exhaustedRunesOf(game, "p1")).toHaveLength(0);
  });
});
