import { describe, expect, it } from "vitest";
import { type CardDefinition, type CardDefinitionMap, type CardInstanceId } from "@/lib/sim/engine";
import { DECK_DEFS } from "./fixtures/decks";
import { scenario } from "../scripts/harness";

const RUNES = { "a-rune-fury": DECK_DEFS["a-rune-fury"]! };
const FURY_RUNES = (n: number) => Array<string>(n).fill("a-rune-fury");

const free = { domains: ["fury" as const], energyCost: 0, powerCost: [], tags: [] };

const bolt: CardDefinition = {
  ...free,
  id: "bolt",
  name: "Bolt",
  type: "spell",
  energyCost: 1,
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "t" },
      { kind: "stun", target: { bound: "t" } },
    ],
  },
};

const deflectUnit = (id: string): CardDefinition => ({
  ...free,
  id,
  name: id,
  type: "unit",
  energyCost: 2,
  might: 2,
  keywords: [{ id: "deflect" }],
});

const DEFS: CardDefinitionMap = {
  ...RUNES,
  bolt,
  enemy: deflectUnit("enemy"),
  enemy2: deflectUnit("enemy2"),
};

describe("payment completed after a step-2 choice (#602)", () => {
  it("pays the Deflect added by a single chosen target without a new payWith", () => {
    const game = scenario(
      { p1: { hand: ["bolt"], runes: FURY_RUNES(3) }, p2: { base: ["enemy"] } },
      DEFS,
      [],
    );
    const rune = game.state.players.p1.base.find(
      (id) => game.state.cards[id]!.defId === "a-rune-fury",
    )!;
    game.play("bolt", { payWith: [{ runeId: rune, ability: "exhaust" }] });
    expect(game.state.pendingDecision).toBeNull();
    const target = Object.values(game.state.cards).find((card) => card.defId === "enemy")!;
    game.passBoth();
    expect(game.state.cards[target.id]!.stunned).toBe(true);
  });

  it("pays the Deflect added by the answered target, then finishes the play", () => {
    const game = scenario(
      { p1: { hand: ["bolt"], runes: FURY_RUNES(3) }, p2: { base: ["enemy", "enemy2"] } },
      DEFS,
      [],
    );
    const rune = game.state.players.p1.base.find(
      (id) => game.state.cards[id]!.defId === "a-rune-fury",
    )!;
    game.play("bolt", { payWith: [{ runeId: rune, ability: "exhaust" }] });
    const decision = game.state.pendingDecision!;
    expect(decision.kind).toBe("chooseObjects");
    const target = decision.options[0] as CardInstanceId;
    game.decide([target]);
    expect(game.state.pendingDecision).toBeNull();
    game.passBoth();
    expect(game.state.cards[target]!.stunned).toBe(true);
  });
});
