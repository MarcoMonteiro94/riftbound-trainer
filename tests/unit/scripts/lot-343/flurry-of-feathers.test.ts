import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, free, makeGame, namedIn, placeAt, type Game } from "./helpers";

const providers = DEFAULT_RULES.effectProviders;
const flurry = free("Flurry of Feathers");
const gust = free("Gust");
const poro = free("Daring Poro");
const defs = defsOf(flurry, gust, poro);

function chooseMode(game: Game, mode: string) {
  const decisions: { seat: string; options: readonly string[] }[] = [];
  driveWith(game, (decision) => {
    if (decision.kind === "chooseMode") {
      const options = decision.options as readonly string[];
      decisions.push({ seat: decision.seat, options });
      expect(options).toContain(mode);
      return [mode];
    }
    if (decision.kind === "chooseObjects") return [decision.options[0]!];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return decisions;
}

describe("Flurry of Feathers: [Reaction]. Choose one — Counter a spell. Or play four 1 Might Bird unit tokens with [Deflect].", () => {
  it("is registered with the two modes", () => {
    expect(CARD_SCRIPTS["Flurry of Feathers"]!.effect).toMatchObject({
      kind: "chooseMode",
      count: 1,
      modes: [
        {
          kind: "sequence",
          steps: [
            { kind: "choose", filter: { type: "spell" }, bind: "spell" },
            { kind: "counter", target: { bound: "spell" } },
          ],
        },
        {
          kind: "playToken",
          token: "Bird",
          count: 4,
          location: "chosen",
          keywords: [{ id: "deflect" }],
        },
      ],
    });
  });

  it("counters a spell when the first mode is chosen", () => {
    const game = makeGame(
      {
        p1: { hand: [gust.id], base: [poro.id], mainDeck: [] },
        p2: { hand: [flurry.id], base: [poro.id], mainDeck: [] },
      },
      defs,
    );
    const [allyPoro] = namedIn(game, "p1", "base", poro.id);
    const [enemyPoro] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p1", [allyPoro!]);
    placeAt(game, 1, "p2", [enemyPoro!]);
    game.play(gust.id);
    game.decide([enemyPoro!]);
    game.apply({ type: "passPriority", seat: "p1" });
    game.play(flurry.id, { seat: "p2" });
    const decisions = chooseMode(game, "0");
    expect(decisions).toHaveLength(1);
    expect(decisions[0]!.seat).toBe("p2");
    expect(namedIn(game, "p1", "trash", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", flurry.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", "token:Bird")).toHaveLength(0);
  });

  it("plays four 1 Might Bird tokens with Deflect when the second mode is chosen", () => {
    const game = makeGame({ p1: { hand: [flurry.id] } }, defs);
    game.play(flurry.id);
    // #598: with no spell to counter, the Bird mode is the only viable one and is taken at once.
    const decisions = chooseMode(game, "1");
    expect(decisions).toHaveLength(0);
    const birds = namedIn(game, "p1", "base", "token:Bird");
    expect(birds).toHaveLength(4);
    for (const bird of birds) {
      expect(game.state.cards[bird]).toMatchObject({ token: true, exhausted: true });
      expect(keywordsOf(game.state, game.defs, bird, providers)).toContainEqual({
        id: "deflect",
        value: 1,
      });
    }
    expect(namedIn(game, "p1", "trash", flurry.id)).toHaveLength(1);
  });

  it("does not offer countering when there is no spell on the chain", () => {
    const game = makeGame({ p1: { hand: [flurry.id], base: [poro.id] } }, defs);
    game.play(flurry.id);
    expect(game.state.pendingDecision).toBeNull();
    expect(() => game.decide(["0"])).toThrow();
  });
});
