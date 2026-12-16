import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, hasKeyword } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const poppy = free("Poppy - Paragon");
const poro = free("Daring Poro");
const defs = defsOf(poppy, poro);
const providers = DEFAULT_RULES.effectProviders;

function playPoppy(opponentPoints: number) {
  const game = makeGame(
    { p1: { hand: [poppy.id], mainDeck: Array<string>(4).fill(poro.id) } },
    defs,
  );
  game.edit((draft) => {
    draft.players.p2.points = opponentPoints;
  });
  game.play(poppy.id);
  resolveAll(game);
  return game;
}

describe("Poppy - Paragon: [Deflect]; when played near opponent's victory, ready me and gain 3 XP.", () => {
  it("is registered with Deflect and the conditional play trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Poppy - Paragon")).toBe(true);
    expect(CARD_SCRIPTS["Poppy - Paragon"]!.keywords).toEqual([{ id: "deflect" }]);
    expect(CARD_SCRIPTS["Poppy - Paragon"]!.abilities).toMatchObject([
      {
        kind: "triggered",
        trigger: {
          event: "cardPlayed",
          filter: { self: true },
          condition: { kind: "withinVictoryScore", whose: "opponent", distance: 3 },
        },
        effect: {
          kind: "sequence",
          steps: [
            { kind: "ready", target: "self" },
            { kind: "gainXp", amount: 3 },
          ],
        },
      },
    ]);
  });

  it("readies itself and gains 3 XP when the opponent is within 3 points of the Victory Score", () => {
    const game = playPoppy(5);
    const [unit] = namedIn(game, "p1", "base", poppy.id);
    expect(game.state.cards[unit!]!.exhausted).toBe(false);
    expect(game.state.players.p1.xp).toBe(3);
    expect(hasKeyword(game.state, game.defs, unit!, "deflect", providers)).toBe(true);
  });

  it("stays exhausted and gains no XP when the opponent is 4 points away", () => {
    const game = playPoppy(4);
    const [unit] = namedIn(game, "p1", "base", poppy.id);
    expect(game.state.cards[unit!]!.exhausted).toBe(true);
    expect(game.state.players.p1.xp ?? 0).toBe(0);
  });
});
