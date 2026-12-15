import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn } from "./helpers";

const guardian = free("Sunlit Guardian");
const defs = defsOf(guardian);
const providers = DEFAULT_RULES.effectProviders;

describe("Sunlit Guardian: [Shield]. [Tank].", () => {
  it("is registered with its printed keywords", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Sunlit Guardian")).toBe(true);
    expect(CARD_SCRIPTS["Sunlit Guardian"]!.keywords).toEqual([{ id: "shield" }, { id: "tank" }]);
  });

  it("carries Shield 1 and Tank on the board", () => {
    const game = makeGame({ p1: { base: [guardian.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", guardian.id);
    expect(keywordsOf(game.state, game.defs, unit!, providers)).toEqual([
      { id: "shield", value: 1 },
      { id: "tank" },
    ]);
  });
});
