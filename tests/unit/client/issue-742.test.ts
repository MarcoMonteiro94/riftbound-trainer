import { describe, expect, it } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards/catalog";
import {
  askingChainItem,
  createScenarioController,
  decisionOffers,
  describeItems,
  pendingTriggerOf,
  triggerEffect,
  yesNoQuestion,
} from "@/lib/sim/client";

const rulesOf = (name: string) => findCatalogCard(name)!.rulesText;

describe("triggerEffect (#742)", () => {
  it("reads a keyword trigger from the reminder text of its line", () => {
    expect(triggerEffect("kw:hunt:0", rulesOf("Scorchclaw"))).toEqual({
      text: "When I conquer or hold, gain 2 XP.",
      optional: false,
    });
  });

  it("reads the single triggered line of a card and marks a 'may' as optional", () => {
    expect(triggerEffect("onHoldMayMoveToBase", rulesOf("Amateur Recital"))).toEqual({
      text: "When you hold here, you may move a unit at a battlefield to its base.",
      optional: true,
    });
  });

  it("has no text when the printed text cannot say which line triggered", () => {
    expect(
      triggerEffect("x", ["When I attack, draw 1.", "When I defend, draw 1."]).text,
    ).toBeNull();
    expect(triggerEffect("x", ["Draw 1."]).text).toBeNull();
  });
});

describe("Scorchclaw and Amateur Recital hold together (#742)", () => {
  it("lists each trigger with its effect, and the mandatory Hunt is never a Yes/No", () => {
    const c = createScenarioController("trigger-order-742");
    const order = c.getState().pendingDecision!;
    expect(order.kind).toBe("orderItems");
    const state = c.getState();
    const ids = order.options as string[];
    const effects = ids.map((id) => {
      const trigger = pendingTriggerOf(state, id)!;
      const name = c.defs[state.cards[trigger.sourceId]!.defId]!.name;
      return { name, ...triggerEffect(trigger.abilityId, rulesOf(name)) };
    });
    expect(effects).toEqual(
      expect.arrayContaining([
        { name: "Scorchclaw", text: "When I conquer or hold, gain 2 XP.", optional: false },
        expect.objectContaining({ name: "Amateur Recital", optional: true }),
      ]),
    );
    expect(Object.keys(describeItems(state, c.defs, ids))).toHaveLength(2);

    // Answer in the offered order and walk the rest: only the Recital asks "you may".
    const questions: string[] = [];
    let guard = 0;
    while (guard++ < 12) {
      const pending = c.getState().pendingDecision;
      if (pending === null) {
        if (c.getState().chain.items.length === 0) break;
        const seat = c.legalIntents("p1").some((i) => i.type === "passPriority") ? "p1" : "p2";
        c.dispatch({ type: "passPriority", seat });
        continue;
      }
      const offers = decisionOffers(c.legalIntents(pending.seat), pending.id);
      if (pending.kind === "yesNo") {
        // The trigger names its own Chain item: the Hunt placed after it is on top.
        expect(typeof pending.params.chainItem).toBe("string");
        const asking = askingChainItem(c.getState(), pending)!;
        const name = c.defs[c.getState().cards[asking.sourceId!]!.defId]!.name;
        questions.push(yesNoQuestion(pending, { name, rulesText: rulesOf(name) }));
      }
      c.dispatch(offers.find((o) => o.answer === false) ?? offers[0]!);
    }
    expect(questions).toEqual(["Amateur Recital: move a unit at a battlefield to its base?"]);
  });
});
