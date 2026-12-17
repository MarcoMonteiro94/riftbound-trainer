import { describe, expect, it } from "vitest";
import {
  createScenarioController,
  decisionOffers,
  optionalClause,
  yesNoQuestion,
} from "@/lib/sim/client";
import { formatEvents } from "@/lib/sim/client/log";
import type { PendingDecision } from "@/lib/sim/engine";

const yesNo = { id: "d1", seat: "p1", kind: "yesNo", options: [], params: {}, resume: {} };

describe("optional trigger prompt (#616)", () => {
  it("names the source card and the effect in one sentence", () => {
    const rulesText = [
      "When you play a spell here, they may give a unit they control here :rb_might: +1 this turn.",
    ];
    expect(optionalClause(rulesText)).toBe("give a unit they control here Might +1 this turn");
    expect(
      yesNoQuestion(yesNo as unknown as PendingDecision, { name: "Abandoned Hall", rulesText }),
    ).toBe("Abandoned Hall: give a unit they control here Might +1 this turn?");
  });

  it("with two optional abilities or none, it falls back to the generic question", () => {
    expect(optionalClause(["You may draw 1.", "You may discard 1."])).toBeNull();
    expect(optionalClause(["Draw 1."])).toBeNull();
    expect(
      yesNoQuestion(yesNo as unknown as PendingDecision, { name: "X", rulesText: ["Draw 1."] }),
    ).toBe("Use this optional effect?");
  });
});

describe("Abandoned Hall scenario (#616)", () => {
  it("asks Yes/No, binds the single target without asking, and logs the effect", () => {
    const c = createScenarioController("abandoned-hall");
    const pending = c.getState().pendingDecision!;
    expect(pending.kind).toBe("yesNo");
    const yes = decisionOffers(c.legalIntents("p1"), pending.id).find((o) => o.answer === true)!;
    expect(c.dispatch(yes).ok).toBe(true);
    // One valid target: no chooseObjects follows.
    expect(c.getState().pendingDecision).toBeNull();

    // The "targeted" line names the unit as the effect is bound; the effect lands on resolve.
    for (let i = 0; i < 6 && c.getState().chain.items.length > 0; i += 1) {
      const seat = c.legalIntents("p1").some((x) => x.type === "passPriority") ? "p1" : "p2";
      expect(c.dispatch({ type: "passPriority", seat }).ok).toBe(true);
    }
    expect(c.getState().chain.items).toHaveLength(0);

    const lines = formatEvents(c.getEvents(), {
      view: c.getView("p1"),
      defs: c.defs,
      viewer: "p1",
    });
    const line = lines.find((l) => l.kind === "mightGiven")!;
    expect(line.text).toMatch(/^Abandoned Hall gave \+1 Might to .+ this turn$/);
    expect(lines.some((l) => /chose .* as the target/.test(l.text))).toBe(false);
  });
});
