import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, type Game } from "./helpers";

const captain = free("Buhru Captain");
const gust = free("Gust");
const defs = defsOf(captain, gust);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function playCaptain(accept: boolean, mode = 0) {
  const game = makeGame(
    { p1: { hand: [captain.id], mainDeck: Array<string>(4).fill(gust.id) } },
    defs,
  );
  game.play(captain.id);
  for (let guard = 0; guard < 30; guard++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "yesNo") game.decide(accept);
      else if (decision.kind === "chooseMode") game.decide([String(mode)]);
      else throw new Error(`Unexpected decision ${decision.kind}`);
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    break;
  }
  expect(game.state.pendingDecision).toBeNull();
  expect(game.state.chain.items).toHaveLength(0);
  const [played] = namedIn(game, "p1", "base", captain.id);
  return { game, played: played! };
}

describe("Buhru Captain: When you play me, you may draw 1 or buff me.", () => {
  it("is registered with an optional Play Effect choosing draw or buff", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Buhru Captain")).toBe(true);
    expect(CARD_SCRIPTS["Buhru Captain"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      optional: true,
      effect: {
        kind: "chooseMode",
        count: 1,
        modes: [
          { kind: "draw", amount: 1 },
          { kind: "buff", target: "self" },
        ],
      },
    });
  });

  it("draws 1 when the draw mode is chosen", () => {
    const { game, played } = playCaptain(true, 0);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(game.state.cards[played]!.counters).toBeUndefined();
    expect(mightOf(game, played)).toBe(3);
  });

  it("buffs itself when the buff mode is chosen", () => {
    const { game, played } = playCaptain(true, 1);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
    expect(game.state.cards[played]!.counters).toEqual({ buff: 1 });
    expect(mightOf(game, played)).toBe(4);
  });

  it("declined, neither draws nor buffs", () => {
    const { game, played } = playCaptain(false);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
    expect(game.state.cards[played]!.counters).toBeUndefined();
    expect(mightOf(game, played)).toBe(3);
  });
});
