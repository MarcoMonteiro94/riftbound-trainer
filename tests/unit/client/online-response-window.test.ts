import { describe, expect, it } from "vitest";
import type { IntentInput } from "@/lib/sim/engine";
import { createScenarioController, SCENARIOS } from "@/lib/sim/client/scenarios";
import {
  deriveResponseWindow,
  responseCostLabel,
  responsePassHint,
  responsePassLabel,
  responseReopenLabel,
  responseRespondLabel,
  responseSubject,
  responseTimingOf,
  responseTopNoun,
  responseTypeLine,
  responseWindowKey,
} from "@/lib/sim/client/online/response-window";

/** p1's Discipline + Abandoned Hall trigger on the Chain, p2 holding Priority with Defy legal. */
function p2ResponseState() {
  const controller = createScenarioController("hall-discipline-defy");
  const decision = controller.getState().pendingDecision!;
  controller.dispatch({
    type: "decide",
    seat: decision.seat,
    decisionId: decision.id,
    answer: true,
  });
  controller.dispatch({ type: "passPriority", seat: "p1" });
  const view = controller.getView("p2");
  const legalIntents = controller.legalIntents("p2");
  expect(view.chain.priority).toBe("p2");
  return { controller, view, legalIntents, defs: SCENARIOS["hall-discipline-defy"].defs };
}

describe("deriveResponseWindow", () => {
  it("opens when the opponent's Chain item is on top and the seat has a legal playable response", () => {
    const { view, legalIntents, defs } = p2ResponseState();
    const window = deriveResponseWindow({
      seat: "p2",
      view,
      legalIntents,
      defs,
    });
    expect(window).not.toBeNull();
    expect(window?.top).toMatchObject({
      kind: "ability",
      controller: "p1",
      name: "Abandoned Hall",
      type: "battlefield",
      abilityOrigin: "triggered",
    });
    expect(window?.topItemId).toBe(view.chain.items[view.chain.items.length - 1]!.id);
    expect(window?.priority).toBe("p2");
    expect(window?.responses).toHaveLength(1);
    expect(window?.responses[0]).toMatchObject({
      kind: "card",
      name: "Defy",
      type: "spell",
      timing: "Reaction",
      cost: "1 Energy + Calm Power",
      payable: true,
    });
    expect(window?.responses[0]!.intent).toMatchObject({
      type: "playCard",
      seat: "p2",
    });
    expect(window?.passIntent).toMatchObject({ type: "passPriority", seat: "p2" });
  });

  it("groups duplicate legal intents of the same card into one response option", () => {
    const { view, legalIntents, defs } = p2ResponseState();
    const play = legalIntents.find((intent) => intent.type === "playCard")!;
    const doubled: IntentInput[] = [...legalIntents, { ...play }, { ...play }];
    const window = deriveResponseWindow({
      seat: "p2",
      view,
      legalIntents: doubled,
      defs,
    });
    expect(window?.responses).toHaveLength(1);
  });

  it("never opens without a legal response intent, even with Priority over the opponent's item", () => {
    const { view, legalIntents, defs } = p2ResponseState();
    const onlyPass = legalIntents.filter(
      (intent) =>
        intent.type !== "playCard" && intent.type !== "hide" && intent.type !== "activateAbility",
    );
    expect(deriveResponseWindow({ seat: "p2", view, legalIntents: onlyPass, defs })).toBeNull();
    // Intents from the other seat never count as the viewer's response.
    const otherSeatPlay = legalIntents.filter((intent) => intent.seat === "p1");
    expect(
      deriveResponseWindow({
        seat: "p2",
        view,
        legalIntents: [...onlyPass, ...otherSeatPlay],
        defs,
      }),
    ).toBeNull();
  });

  it("is null for the seat's own action on top, for the waiting seat, and without Priority", () => {
    const own = createScenarioController("spell-on-chain");
    const ownView = own.getView("p1");
    expect(
      deriveResponseWindow({
        seat: "p1",
        view: ownView,
        legalIntents: own.legalIntents("p1"),
        defs: own.defs,
      }),
    ).toBeNull();
    // p2 waits for p1 on the same chain.
    expect(
      deriveResponseWindow({
        seat: "p2",
        view: own.getView("p2"),
        legalIntents: own.legalIntents("p2"),
        defs: own.defs,
      }),
    ).toBeNull();
    const { view, legalIntents, defs } = p2ResponseState();
    expect(
      deriveResponseWindow({
        seat: "p2",
        view: { ...view, chain: { ...view.chain, priority: "p1" } },
        legalIntents,
        defs,
      }),
    ).toBeNull();
  });

  it("is null with an empty Chain (Showdown Focus), a pending decision or a finished match", () => {
    const showdown = createScenarioController("showdown");
    expect(
      deriveResponseWindow({
        seat: "p1",
        view: showdown.getView("p1"),
        legalIntents: showdown.legalIntents("p1"),
        defs: showdown.defs,
      }),
    ).toBeNull();

    const { view, legalIntents, defs } = p2ResponseState();
    const initialPending =
      createScenarioController("hall-discipline-defy").getState().pendingDecision;
    expect(initialPending).not.toBeNull();
    expect(
      deriveResponseWindow({
        seat: "p2",
        view: { ...view, pendingDecision: initialPending },
        legalIntents,
        defs,
      }),
    ).toBeNull();
    expect(
      deriveResponseWindow({
        seat: "p2",
        view: { ...view, status: { kind: "finished", winner: "p1", reason: "concede" } },
        legalIntents,
        defs,
      }),
    ).toBeNull();
  });

  it("uses the engine's legal intents without re-deriving costs or rules (Defy vs expensive spell)", () => {
    const { view, legalIntents, defs } = p2ResponseState();
    const play = legalIntents.find((intent) => intent.type === "playCard")!;
    // Simulate the engine rejecting the response: no playCard intent means no window.
    const withoutPlay = legalIntents.filter((intent) => intent !== play);
    expect(deriveResponseWindow({ seat: "p2", view, legalIntents: withoutPlay, defs })).toBeNull();
    // When the engine offers it, the window carries that exact canonical intent.
    const window = deriveResponseWindow({ seat: "p2", view, legalIntents, defs });
    expect(window?.responses[0]!.intent).toEqual(play);
  });

  it("keeps a stable key for the same window and changes it with a new top item or response set", () => {
    const { view, legalIntents, defs } = p2ResponseState();
    const first = deriveResponseWindow({ seat: "p2", view, legalIntents, defs })!;
    const again = deriveResponseWindow({ seat: "p2", view, legalIntents, defs })!;
    expect(again.key).toBe(first.key);
    expect(first.key).toBe(
      responseWindowKey({
        seat: "p2",
        topItemId: view.chain.items[view.chain.items.length - 1]!.id,
        priority: "p2",
        responseKeys: first.responses.map((option) => option.key),
      }),
    );
    expect(
      responseWindowKey({
        seat: "p2",
        topItemId: "another-item",
        priority: "p2",
        responseKeys: first.responses.map((option) => option.key),
      }),
    ).not.toBe(first.key);
    expect(
      responseWindowKey({
        seat: "p2",
        topItemId: first.topItemId,
        priority: "p2",
        responseKeys: ["card:another"],
      }),
    ).not.toBe(first.key);
  });

  it("falls back safely when definitions are missing and still uses the seat's legal intent", () => {
    const { view, legalIntents } = p2ResponseState();
    const window = deriveResponseWindow({ seat: "p2", view, legalIntents });
    expect(window?.top.name).toBe("Unknown card");
    expect(window?.top.cost).toBeNull();
    expect(window?.responses[0]).toMatchObject({
      name: "Unknown card",
      cost: "Unknown cost",
      payable: true,
    });
  });
});

describe("response labels and metadata helpers", () => {
  it("formats costs and timing from the printed definition", () => {
    const defy = SCENARIOS["hall-discipline-defy"].defs["b-reaction"]!;
    expect(responseTimingOf(defy)).toBe("Reaction");
    expect(responseCostLabel(defy)).toBe("1 Energy + Calm Power");
    expect(responseTypeLine("spell")).toBe("Spell");
    expect(responseTypeLine(null)).toBeNull();
    expect(responseCostLabel(undefined)).toBe("Unknown cost");
    expect(responseTimingOf(undefined)).toBeNull();
  });

  it("uses player vocabulary for respond, pass and reopen labels", () => {
    const { view, legalIntents, defs } = p2ResponseState();
    const window = deriveResponseWindow({ seat: "p2", view, legalIntents, defs })!;
    expect(responseRespondLabel(window.responses[0]!.name)).toBe("Respond with Defy");
    expect(responsePassLabel(window.top)).toBe("Pass — let Abandoned Hall resolve");
    expect(responsePassHint(window.top)).toBe("Abandoned Hall resolves without a response.");
    expect(responseReopenLabel(window.top)).toBe("Respond to Abandoned Hall");
    expect(responseTopNoun(window.top)).toBe("triggered ability");
    expect(responseSubject(window.top)).toBe("Abandoned Hall");
  });
});
