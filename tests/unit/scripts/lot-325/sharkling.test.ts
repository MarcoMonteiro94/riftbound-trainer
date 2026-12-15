import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, settle } from "./helpers";

const sharkling = free("Sharkling");
const defs = defsOf(sharkling);
const providers = DEFAULT_RULES.effectProviders;

describe("Sharkling: [Accelerate]. [Assault 4].", () => {
  it("is registered with Accelerate and Assault 4", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Sharkling")).toBe(true);
    expect(CARD_SCRIPTS["Sharkling"]!.keywords).toEqual([
      { id: "accelerate" },
      { id: "assault", value: 4 },
    ]);
  });

  it("enters exhausted without Accelerate and ready when Accelerate is paid", () => {
    const plain = makeGame({ p1: { hand: [sharkling.id] } }, defs);
    plain.play(sharkling.id);
    settle(plain);
    expect(plain.state.pendingDecision).toBeNull();
    resolveAll(plain);
    const [normal] = namedIn(plain, "p1", "base", sharkling.id);
    expect(plain.state.cards[normal!]!.exhausted).toBe(true);
    expect(keywordsOf(plain.state, plain.defs, normal!, providers)).toContainEqual({
      id: "assault",
      value: 4,
    });
    expect(getMight(plain.state, plain.defs, normal!, providers)).toBe(1);

    const accelerated = makeGame({ p1: { hand: [sharkling.id] } }, defs);
    accelerated.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.fury = 1;
    });
    accelerated.play(sharkling.id);
    settle(accelerated);
    expect(accelerated.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    accelerated.decide(true);
    resolveAll(accelerated);
    const [ready] = namedIn(accelerated, "p1", "base", sharkling.id);
    expect(accelerated.state.cards[ready!]!.exhausted).toBe(false);
    expect(accelerated.state.runePools.p1.energy).toBe(0);
    expect(accelerated.state.runePools.p1.power.fury).toBe(0);
  });
});
