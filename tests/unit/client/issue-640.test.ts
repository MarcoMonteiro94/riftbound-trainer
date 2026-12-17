import { describe, expect, it } from "vitest";
import { createScenarioController, runeGroups, withGroupCount } from "@/lib/sim/client";
import type { CardInstanceId } from "@/lib/sim/engine";

// #640: Annie - Dark Child readies up to 2 runes at the end of every turn. From turn 3 on there
// are many exhausted runes: the panel lists them grouped by type with a count, and a group's
// count picks that many of its runes.
describe("annie-ready-runes-late (scenario)", () => {
  it("asks p1 to ready up to 2 of 6 exhausted runes", () => {
    const controller = createScenarioController("annie-ready-runes-late");
    const state = controller.getState();
    const decision = state.pendingDecision!;
    expect(decision).toMatchObject({ seat: "p1", kind: "chooseObjects", params: { max: 2 } });
    const options = decision.options as readonly CardInstanceId[];
    expect(options).toHaveLength(6);
    for (const id of options) expect(state.cards[id]!.exhausted).toBe(true);
  });
});

describe("runeGroups", () => {
  const controller = createScenarioController("annie-ready-runes-late");
  const view = controller.getView("p1");
  const options = view.pendingDecision!.options as readonly string[];

  it("groups the runes by type, in row order, with all of their ids", () => {
    const groups = runeGroups(view, controller.defs, options)!;
    expect(groups.map((group) => group.name).sort()).toEqual(["Chaos Rune", "Fury Rune"]);
    expect(groups.flatMap((group) => group.ids).sort()).toEqual([...options].sort());
    for (const group of groups) {
      expect(group.ids).toHaveLength(3);
      expect(group.exhausted).toBe(true);
      // Row order inside the group.
      expect(group.ids).toEqual(options.filter((id) => group.ids.includes(id)));
    }
  });

  it("is null when an option is not a rune", () => {
    const units = createScenarioController("decision-choose-objects");
    const unitView = units.getView("p1");
    const ids = unitView.pendingDecision!.options as readonly string[];
    expect(runeGroups(unitView, units.defs, ids)).toBeNull();
  });

  it("splits ready and exhausted runes of the same type and says which is which", () => {
    const groups = runeGroups(
      {
        ...view,
        cards: {
          ...view.cards,
          [options[0]!]: { ...view.cards[options[0] as CardInstanceId]!, exhausted: false },
        },
      },
      controller.defs,
      options,
    )!;
    expect(groups).toHaveLength(3);
    const ready = groups.find((group) => !group.exhausted)!;
    expect(ready.ids).toEqual([options[0]]);
    expect(ready.label).toMatch(/\(ready\)$/);
    const twin = groups.find((group) => group.exhausted && group.name === ready.name)!;
    expect(twin.label).toBe(`${ready.name} (exhausted)`);
    const other = groups.find((group) => group.name !== ready.name)!;
    expect(other.label).toBe(other.name);
  });
});

describe("withGroupCount", () => {
  const group = {
    key: "fury",
    name: "Fury Rune",
    label: "Fury Rune",
    exhausted: true,
    ids: ["a", "b", "c"],
  };

  it("adds the group's first unchosen runes, keeping the others chosen", () => {
    expect(withGroupCount(["x"], group, 1, 2)).toEqual(["x", "a"]);
    expect(withGroupCount(["b"], group, 2, 2)).toEqual(["b", "a"]);
  });

  it("removes the group's last chosen runes first", () => {
    expect(withGroupCount(["a", "x", "c"], group, 1, 3)).toEqual(["a", "x"]);
    expect(withGroupCount(["a", "c"], group, 0, 2)).toEqual([]);
  });

  it("never passes the decision's max or the group's size", () => {
    expect(withGroupCount(["x"], group, 3, 2)).toEqual(["x", "a"]);
    expect(withGroupCount([], group, 9, 9)).toEqual(["a", "b", "c"]);
  });
});
