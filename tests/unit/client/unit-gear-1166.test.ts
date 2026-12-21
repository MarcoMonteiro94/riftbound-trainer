import { produce } from "immer";
import { describe, expect, it } from "vitest";
import {
  addEffect,
  assertConservation,
  moveCard,
  type CardInstanceId,
  type GameState,
} from "@/lib/sim/engine";
import { buildTableView } from "@/lib/sim/client";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import { buildState } from "../engine/fixtures/build-state";

// #1166: a unit gear (Orianna - Lady of Clockwork, Upgrade!!!) is both Gear and Unit:
// the table view exposes its Might, keeps it on its host when Attached, and counts it in
// the battlefield's Might total.

const unitGearEffect = (state: GameState, target: CardInstanceId, might = 1): GameState =>
  produce(state, (draft) => {
    const sourceId = draft.players.p1.legendZone[0]!;
    addEffect(draft, DECK_DEFS, {
      sourceId,
      target,
      op: { kind: "unitGear", might },
      duration: "whileSourceOnBoard",
    });
  });

function inBase(state: GameState, defId: string): CardInstanceId {
  const id = state.players.p1.base.find((cardId) => state.cards[cardId]!.defId === defId);
  if (id === undefined) throw new Error(`no ${defId} in p1 Base`);
  return id;
}

describe("#1166 table view: unit gear is shown as a unit", () => {
  it("gives a loose unit gear its Might and labels it in the Base", () => {
    const base = buildState({ p1: { base: ["a-gear"] } });
    const gear = inBase(base, "a-gear");
    const state = unitGearEffect(base, gear);
    assertConservation(state);
    const view = buildTableView(state, DECK_DEFS, "p1");
    const card = view.you.base.find((c) => c.id === gear)!;
    expect(card.might).toEqual({ printed: 0, effective: 1 });
    expect(card.label).toBe("a-gear, gear, cost 1, 1 Might, ready");
  });

  it("keeps an Attached unit gear on its host with its Might in the label", () => {
    const base = buildState({ p1: { base: ["a-unit-1", "a-gear"] } });
    const unit = inBase(base, "a-unit-1");
    const gear = inBase(base, "a-gear");
    const withAttachment = produce(base, (draft) => {
      draft.cards[gear]!.attachedTo = unit;
      draft.cards[unit]!.attachments = [gear];
    });
    const state = unitGearEffect(withAttachment, gear);
    assertConservation(state);
    const view = buildTableView(state, DECK_DEFS, "p1");
    const host = view.you.base.find((c) => c.id === unit)!;
    expect(view.you.base).toHaveLength(1);
    const attached = host.equipped?.find((c) => c.id === gear);
    expect(attached).toBeDefined();
    expect(attached!.might).toEqual({ printed: 0, effective: 1 });
    expect(attached!.label).toContain("1 Might");
    expect(attached!.label).toContain("attached");
  });

  it("uses the effect's own Might (Upgrade!!! makes 3 Might gear units)", () => {
    const base = buildState({ p1: { base: ["a-gear"] } });
    const gear = inBase(base, "a-gear");
    const state = unitGearEffect(base, gear, 3);
    assertConservation(state);
    const view = buildTableView(state, DECK_DEFS, "p1");
    const card = view.you.base.find((c) => c.id === gear)!;
    expect(card.might).toEqual({ printed: 0, effective: 3 });
    expect(card.label).toBe("a-gear, gear, cost 1, 3 Might, ready");
  });

  it("puts a loose unit gear on its battlefield and sums its Might", () => {
    const base = buildState({ p1: { base: ["a-gear"] } });
    const gear = inBase(base, "a-gear");
    const onField = produce(base, (draft) => {
      moveCard(draft, gear, { zone: "battlefield", battlefield: 0, slot: "units" });
    });
    const state = unitGearEffect(onField, gear);
    assertConservation(state);
    const view = buildTableView(state, DECK_DEFS, "p1");
    const bf = view.battlefields[0]!;
    const card = bf.yourUnits.find((c) => c.id === gear)!;
    expect(card.might).toEqual({ printed: 0, effective: 1 });
    expect(card.label).toContain("1 Might");
    expect(bf.yourMight).toBe(1);
  });

  it("counts an Attached unit gear in its battlefield's Might total", () => {
    const base = buildState({ p1: { base: ["a-unit-1", "a-gear"] } });
    const unit = inBase(base, "a-unit-1");
    const gear = inBase(base, "a-gear");
    const onField = produce(base, (draft) => {
      moveCard(draft, gear, { zone: "battlefield", battlefield: 0, slot: "gear" });
      moveCard(draft, unit, { zone: "battlefield", battlefield: 0, slot: "units" });
      draft.cards[gear]!.attachedTo = unit;
      draft.cards[unit]!.attachments = [gear];
    });
    const state = unitGearEffect(onField, gear);
    assertConservation(state);
    const view = buildTableView(state, DECK_DEFS, "p1");
    const bf = view.battlefields[0]!;
    const host = bf.yourUnits.find((c) => c.id === unit)!;
    const attached = host.equipped?.find((c) => c.id === gear);
    expect(attached).toBeDefined();
    expect(attached!.might).toEqual({ printed: 0, effective: 1 });
    expect(attached!.label).toContain("1 Might");
    expect(bf.yourMight).toBe(2);
  });
});
