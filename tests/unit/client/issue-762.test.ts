import { describe, expect, it } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards/catalog";
import {
  createGame,
  projectState,
  type CardInstanceId,
  type GameEvent,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import {
  createScenarioController,
  describeEquipmentOptions,
  objectsPrompt,
  objectBounds,
  optionalClause,
  printedAbilityText,
  yesNoQuestion,
} from "@/lib/sim/client";
import { formatEvents } from "@/lib/sim/client/log";
import { chainItemId, decisionId } from "@/lib/sim/engine";
import { DECK_DEFS, duelConfig } from "@tests/unit/engine/fixtures/decks";

const rulesOf = (name: string) => findCatalogCard(name)!.rulesText;

describe("log lines say who did what (#762)", () => {
  const state = createGame(duelConfig(3), DECK_DEFS);
  const hand = state.players.p1.hand as readonly CardInstanceId[];
  const view = projectState(state, "p1");
  const line = (event: GameEvent, viewer: Seat = "p1") =>
    formatEvents([event], { view, defs: DECK_DEFS, viewer })[0]!.text;
  const targeted = (sourceType: "spell" | "ability"): GameEvent => ({
    kind: "targeted",
    seat: "p1",
    item: chainItemId("i1"),
    source: hand[0]!,
    sourceType,
    targets: [hand[1]!],
  });
  const name = (id: CardInstanceId) => DECK_DEFS[state.cards[id]!.defId]!.name;

  it("an ability targets: the source card is the subject, not the player", () => {
    expect(line(targeted("ability"))).toBe(
      `${name(hand[0]!)}'s ability targeted ${name(hand[1]!)}`,
    );
  });
  it("a spell keeps the player as the subject", () => {
    expect(line(targeted("spell"))).toBe(`You targeted ${name(hand[1]!)} with ${name(hand[0]!)}`);
  });
  it("separates the pass of Focus from the end of the Showdown", () => {
    const ended: GameEvent = { kind: "showdownEnded", battlefield: hand[0]!, passedBy: "p2" };
    expect(line(ended)).toBe(`Opponent passed Focus; Showdown at ${name(hand[0]!)} ended`);
  });
  it("names who readied a card", () => {
    expect(line({ kind: "readied", card: hand[0]!, by: "p1" })).toBe(
      `You readied ${name(hand[0]!)}`,
    );
  });
  it("says which Runes were channeled when the viewer sees them", () => {
    expect(line({ kind: "runesChanneled", seat: "p1", runes: [hand[0]!] })).toBe(
      `You channeled ${name(hand[0]!)}`,
    );
    expect(
      line({
        kind: "runesChanneled",
        seat: "p2",
        runes: state.players.p2.hand.slice(0, 2) as CardInstanceId[],
      }),
    ).toBe("Opponent channeled 2 Runes");
  });
  it("a yes/no says it is optional, and the answer says used or skipped", () => {
    const asked: GameEvent = {
      kind: "decisionRequested",
      id: decisionId("d1"),
      seat: "p1",
      decision: "yesNo",
    };
    expect(line(asked)).toBe("You may use an optional effect");
    const decided = (answer: boolean): GameEvent => ({
      kind: "decided",
      id: decisionId("d1"),
      seat: "p1",
      decision: "yesNo",
      answer,
    });
    expect(line(decided(true))).toBe("You used the optional effect");
    expect(line(decided(false))).toBe("You skipped the optional effect");
  });
});

describe("the legend's ability reads as printed (#762)", () => {
  it("uses the printed text of the single activated line", () => {
    expect(
      printedAbilityText("playSandSoldierAfterEquipment", rulesOf("Azir - Emperor of the Sands")),
    ).toBe(
      "Play a 2 Might Sand Soldier unit token to your base. Use only if you've played an Equipment this turn.",
    );
  });
  it("has no text for a keyword or when the printed text cannot say", () => {
    expect(printedAbilityText("kw:equip:0", ["[Equip 2]"])).toBeNull();
    expect(printedAbilityText("x", ["Draw 1."])).toBeNull();
  });
});

describe("Azir - Sovereign's optional prompt (#762)", () => {
  it("ignores the reminder text of Accelerate", () => {
    expect(optionalClause(rulesOf("Azir - Sovereign"))).toBe(
      "move any number of your token units to this battlefield",
    );
  });
  it("names the card and the clause", () => {
    const decision = createScenarioController("decision-yes-no").getState().pendingDecision!;
    expect(
      yesNoQuestion(decision, { name: "Azir - Sovereign", rulesText: rulesOf("Azir - Sovereign") }),
    ).toBe("Azir - Sovereign: move any number of your token units to this battlefield?");
  });
});

describe("the Weaponmaster prompt (#762)", () => {
  function pending() {
    const c = createScenarioController("azir-weaponmaster");
    const send = (pred: (i: IntentInput) => boolean) =>
      c.dispatch(c.legalIntents("p1").find(pred)!);
    send((i) => i.type === "playCard" && i.cardId === "c99");
    send((i) => i.type === "activateAbility" && i.sourceId === "c45");
    for (let g = 0; g < 6 && c.getState().pendingDecision === null; g++) {
      const seat = c.legalIntents("p1").some((i) => i.type === "passPriority") ? "p1" : "p2";
      c.dispatch({ type: "passPriority", seat });
    }
    return { c, decision: c.getState().pendingDecision! };
  }

  it("says Weaponmaster and attach, not 'choose up to 1 target'", () => {
    const { c, decision } = pending();
    const state = c.getState();
    const prompt = objectsPrompt(decision, objectBounds(decision), "Sand Soldier", "gear", {
      view: state,
    });
    expect(prompt).toBe("Sand Soldier (Weaponmaster): attach up to 1 Equipment to it");
  });

  it("tells where each Equipment is and whether it is equipped", () => {
    const { c, decision } = pending();
    const labels = describeEquipmentOptions(
      c.getState(),
      c.defs,
      decision.options as string[],
      "p1",
    );
    expect(Object.values(labels)).toEqual([
      expect.stringMatching(/\((?:in|at) .*Base.*unequipped\)$/),
    ]);
  });
});
