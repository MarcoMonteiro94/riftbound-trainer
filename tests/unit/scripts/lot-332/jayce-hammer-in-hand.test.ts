import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, hasKeyword, keywordValue } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, free, makeGame, namedIn } from "./helpers";

const jayce = free("Jayce - Hammer in Hand");
const sergeant = free("Vanguard Sergeant");
const gate = free("Acceleration Gate");
const defs = defsOf(jayce, sergeant, gate);
const providers = DEFAULT_RULES.effectProviders;

function readyWithCard(mode: number, target: "jayce" | "sergeant" = "jayce") {
  const game = makeGame({ p1: { hand: [gate.id], base: [jayce.id, sergeant.id] } }, defs);
  const [jayceId] = namedIn(game, "p1", "base", jayce.id);
  const [sergeantId] = namedIn(game, "p1", "base", sergeant.id);
  game.edit((draft) => {
    draft.cards[jayceId!]!.exhausted = true;
    draft.cards[sergeantId!]!.exhausted = true;
  });
  const modesSeen: (readonly string[])[] = [];
  game.play(gate.id);
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") {
      return [target === "jayce" ? jayceId! : sergeantId!];
    }
    if (decision.kind === "chooseMode") {
      modesSeen.push(decision.options as readonly string[]);
      return [String(mode)];
    }
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return { game, jayceId: jayceId!, sergeantId: sergeantId!, modesSeen };
}

describe("Jayce - Hammer in Hand: When I become ready, choose one to give me this turn.", () => {
  it("is registered with the readied trigger and the three keyword modes", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Jayce - Hammer in Hand")).toBe(true);
    expect(CARD_SCRIPTS["Jayce - Hammer in Hand"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "readied", filter: { self: true } },
      effect: { kind: "chooseMode", count: 1 },
    });
  });

  it("gives Assault 2, Deflect 2 or Ganking this turn when it becomes ready", () => {
    for (const mode of [0, 1, 2]) {
      const { game, jayceId, modesSeen } = readyWithCard(mode);
      expect(modesSeen[0]).toEqual(["0", "1", "2"]);
      expect(hasKeyword(game.state, game.defs, jayceId, "assault", providers)).toBe(mode === 0);
      expect(hasKeyword(game.state, game.defs, jayceId, "deflect", providers)).toBe(mode === 1);
      expect(hasKeyword(game.state, game.defs, jayceId, "ganking", providers)).toBe(mode === 2);
      if (mode === 0) {
        expect(keywordValue(game.state, game.defs, jayceId, "assault", providers)).toBe(2);
      }
      if (mode === 1) {
        expect(keywordValue(game.state, game.defs, jayceId, "deflect", providers)).toBe(2);
      }
    }
  });

  it("does not trigger when another unit becomes ready", () => {
    const { game, jayceId } = readyWithCard(0, "sergeant");
    expect(hasKeyword(game.state, game.defs, jayceId, "assault", providers)).toBe(false);
    expect(hasKeyword(game.state, game.defs, jayceId, "deflect", providers)).toBe(false);
    expect(hasKeyword(game.state, game.defs, jayceId, "ganking", providers)).toBe(false);
  });
});
