import { describe, expect, it } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards";
import { assertConservation, projectState } from "@/lib/sim/engine";
import { buildTableView, cardLabel, HIDDEN_CARD_LABEL, type CardView } from "@/lib/sim/client";
import { createScenarioController, SCENARIOS } from "@/lib/sim/client/scenarios";
import {
  fullBoardPreview,
  projectedPreview,
  TABLE_PREVIEW_IDS,
  tablePreview,
} from "@/lib/sim/client/fixtures/table-previews";

// Also read cleanly by the red-first job, which typechecks these tests against main's src.
type WithBackdrop = CardView & { tokenBackdropUrl?: string | null };
const backdropOf = (card: CardView): string | null | undefined =>
  (card as WithBackdrop).tokenBackdropUrl;

const full = () => {
  const { state, defs, viewer } = projectedPreview("full-board");
  return buildTableView(state, defs, viewer);
};
const byName = (cards: readonly CardView[], name: string) => {
  const card = cards.find((c) => c.name === name);
  if (!card) throw new Error(`no ${name} in ${cards.map((c) => c.name).join(", ")}`);
  return card;
};

describe("cardLabel", () => {
  it("names the card, its Might and its states in English", () => {
    expect(
      cardLabel({
        name: "Annie - Fiery",
        type: "unit",
        energyCost: 5,
        might: { printed: 4, effective: 4 },
        exhausted: true,
        damage: 0,
        buffs: 0,
        stunned: false,
        keywords: [],
      }),
    ).toBe("Annie - Fiery, unit, cost 5, 4 Might, exhausted");
    expect(
      cardLabel({
        name: "Sai Scout",
        type: "unit",
        energyCost: 6,
        might: { printed: 5, effective: 6 },
        exhausted: false,
        damage: 2,
        buffs: 1,
        stunned: true,
        keywords: ["Assault 2", "Tank"],
      }),
    ).toBe("Sai Scout, unit, cost 6, 6 Might, ready, 2 damage, buffed, stunned, Assault 2, Tank");
  });

  it("leaves Might out of a card that is not a unit", () => {
    expect(
      cardLabel({
        name: "Incinerate",
        type: "spell",
        energyCost: 2,
        might: null,
        exhausted: false,
        damage: 0,
        buffs: 0,
        stunned: false,
        keywords: [],
      }),
    ).toBe("Incinerate, spell, cost 2, ready");
  });
});

describe("full-board preview", () => {
  it("only moves cards between zones (conservation holds, full and projected)", () => {
    const { state } = fullBoardPreview();
    expect(() => assertConservation(state)).not.toThrow();
    expect(() => assertConservation(projectState(state, "p1"))).not.toThrow();
  });

  it("puts each unit on its battlefield with the effective Might and its states", () => {
    const view = full();
    const [held, contested] = view.battlefields;
    expect(held!.status).toBe("controlled");
    expect(held!.statusText).toBe("Controlled by you");
    // The held battlefield is the Windswept Hillock (#105): its units have [Ganking].
    expect(byName(held!.yourUnits, "Annie - Fiery").label).toBe(
      "Annie - Fiery, unit, cost 5, 4 Might, exhausted, Ganking",
    );
    expect(byName(held!.yourUnits, "Sai Scout").label).toBe(
      "Sai Scout, unit, cost 6, 5 Might, ready, 2 damage, Vision, Ganking",
    );
    // Buff (+1, layer 4) and a granted keyword plus +2 this turn (layers 3 and 4).
    expect(byName(held!.yourUnits, "Pouty Poro").might).toEqual({ printed: 2, effective: 3 });
    expect(byName(held!.yourUnits, "Pouty Poro").label).toBe(
      "Pouty Poro, unit, cost 2, 3 Might, ready, buffed, Deflect 1, Ganking",
    );
    expect(byName(held!.yourUnits, "Mystic Poro").label).toBe(
      "Mystic Poro, unit, cost 2, 4 Might, ready, Vision, Ganking, Assault 2",
    );
    expect(held!.opponentUnits).toEqual([]);

    expect(contested!.status).toBe("contested");
    expect(contested!.statusText).toBe("Contested");
    expect(contested!.yourUnits.map((u) => u.label)).toEqual([
      "Maddened Marauder, unit, cost 5, 4 Might, ready, 1 damage, Tank",
    ]);
    expect(contested!.opponentUnits.map((u) => u.label)).toEqual([
      "Garen - Rugged, unit, cost 6, 5 Might, ready, Assault 2, Shield 2",
      "Vanguard Sergeant, unit, cost 4, 4 Might, exhausted",
    ]);
  });

  it("hides the opponent's hand and Facedown card, keeping their count", () => {
    const view = full();
    expect(view.opponent.hand).toHaveLength(11);
    expect(view.opponent.hand.every((c) => c.hidden && c.label === HIDDEN_CARD_LABEL)).toBe(true);
    expect(view.you.hand).toHaveLength(12);
    expect(view.you.hand.every((c) => !c.hidden)).toBe(true);
    const facedown = view.battlefields[1]!.facedown;
    expect(facedown?.hidden).toBe(true);
    // Your own facedown card is visible to you and says so.
    const own = view.battlefields[0]!.facedown;
    expect(own?.hidden).toBe(false);
    expect(own?.label).toBe("Gust, spell, cost 1, ready, Reaction, facedown");
    expect(JSON.stringify(view.opponent.hand)).not.toContain("garen");
  });

  it("carries the catalog art of visible cards and never of hidden or Facedown ones", () => {
    const view = full();
    const art = (name: string) => findCatalogCard(name)?.imageUrl;
    const visible = [...view.you.hand, ...view.you.base].filter((c) => art(c.name));
    expect(visible.length).toBeGreaterThan(0);
    for (const card of visible) expect(card.imageUrl).toBe(art(card.name));
    // The opponent's hand is a placeholder: no art to leak.
    expect(view.opponent.hand.every((c) => c.hidden && c.imageUrl === null)).toBe(true);
    // Your own Facedown card is a real card, but its art stays off (it is face down).
    const own = view.battlefields[0]!.facedown;
    expect(own?.hidden).toBe(false);
    expect(findCatalogCard(own!.name)?.imageUrl).toMatch(/^https:/);
    expect(own?.imageUrl).toBeNull();
    expect(view.battlefields[1]!.facedown?.imageUrl).toBeNull();
  });

  it("carries rune art and the Rune Deck card from the catalog", () => {
    const view = full();
    expect(view.you.runes.every((rune) => rune.name.length > 0)).toBe(true);
    expect(view.you.runes.some((rune) => rune.imageUrl?.startsWith("https:"))).toBe(true);
    expect(view.you.runeDeckCard?.imageUrl).toMatch(/^https:/);
    expect(view.you.runeDeckCard?.name).toMatch(/Rune$/);
  });

  it("uses the prompted Rune Deck name when the match config provides it", () => {
    const { state, defs, viewer } = projectedPreview("main-phase");
    const named = buildTableView(state, defs, viewer, undefined, {
      runeDeckNames: { p1: "Fury Rune", p2: "Calm Rune" },
    });
    expect(named.you.runeDeckCard?.name).toBe("Fury Rune");
    expect(named.you.runeDeckCard?.imageUrl).toMatch(/^https:/);
    expect(named.opponent.runeDeckCard?.name).toBe("Calm Rune");
  });

  it("shows runes, pool, counters, legend, champion zone and points", () => {
    const view = full();
    expect(view.you.runes).toHaveLength(5);
    expect(view.you.runes.filter((r) => r.exhausted)).toHaveLength(2);
    expect(view.you.runes[0]!.label).toMatch(/Rune, exhausted$/);
    expect(view.you.pool.energy).toBe(2);
    expect(view.you.pool.power.chaos).toBe(1);
    expect(view.opponent.runes.filter((r) => r.exhausted)).toHaveLength(1);
    expect(view.you.legend?.name).toBe("Annie - Dark Child");
    expect(view.you.champion).toEqual([]);
    expect(view.battlefields.every((b) => b.showdown === null)).toBe(true);
    expect(view.opponent.champion.map((c) => c.name)).toEqual(["Garen - Commander"]);
    expect(view.you.trash.map((c) => c.name)).toEqual(["Incinerate"]);
    expect(view.you.banishment).toEqual([]);
    expect(view.you.points).toBe(5);
    expect(view.opponent.points).toBe(6);
    expect(view.victoryScore).toBe(8);
    expect(view.you.mainDeckCount).toBeGreaterThan(0);
    expect(view.you.runeDeckCount).toBe(7);
    expect(byName(view.opponent.base, "Petty Officer").label).toBe(
      "Petty Officer, unit, cost 5, 5 Might, ready, stunned, Assault 1",
    );
    expect(byName(view.opponent.base, "Dune Drake").might).toEqual({ printed: 5, effective: 3 });
    expect(view.turnText).toBe("Turn 3 · Your turn · Main Phase");
  });
});

describe("scenario previews", () => {
  it.each(TABLE_PREVIEW_IDS)("%s builds a table view from the viewer's projection", (id) => {
    const { state, defs, viewer } = projectedPreview(id);
    const view = buildTableView(state, defs, viewer);
    expect(view.battlefields).toHaveLength(2);
    expect(view.opponent.hand.every((c) => c.hidden)).toBe(true);
  });

  it("main-phase shows uncontrolled battlefields", () => {
    const { state, defs, viewer } = projectedPreview("main-phase");
    const view = buildTableView(state, defs, viewer);
    expect(view.battlefields.map((b) => b.statusText)).toEqual(["Uncontrolled", "Uncontrolled"]);
  });
});

describe("buildTableView guards", () => {
  it("throws on a visible card with no definition instead of hiding it", () => {
    const { state, viewer } = projectedPreview("full-board");
    expect(() => buildTableView(state, {}, viewer)).toThrow(/no definition/);
  });
});

describe("battlefield Might by side (#506)", () => {
  const effective = (cards: readonly CardView[]) =>
    cards.reduce((sum, card) => sum + Math.max(0, card.might!.effective), 0);

  it("sums each side's Effective Might, buffs and modifiers included", () => {
    const [hillock, pit] = full().battlefields;
    expect(hillock!.yourMight).toBe(effective(hillock!.yourUnits));
    // Two buffed units (2 → 3, 2 → 4): the badge reads the engine, not the print.
    expect(hillock!.yourMight).toBe(16);
    expect(hillock!.yourUnits.reduce((sum, card) => sum + card.might!.printed, 0)).toBe(13);
    expect(pit!.yourMight).toBe(4);
    expect(pit!.opponentMight).toBe(9);
  });

  it("is null on a side without units", () => {
    const { state, defs, viewer } = projectedPreview("showdown");
    const [occupied, empty] = buildTableView(state, defs, viewer).battlefields;
    expect(occupied!.yourMight).toBe(2);
    expect(occupied!.opponentMight).toBeNull();
    expect(empty!.yourMight).toBeNull();
    expect(empty!.opponentMight).toBeNull();
  });

  it("adds a stored Might modifier and counts a negative Might as 0", () => {
    const { state, defs, viewer } = projectedPreview("full-board");
    const pit = state.battlefields[1]!;
    const mine = pit.units.find((id) => state.cards[id]!.controller === viewer)!;
    const modify = (amount: number): typeof state => ({
      ...state,
      effects: [
        ...state.effects,
        {
          id: "effect:test",
          timestamp: state.nextTimestamp,
          sourceId: mine,
          target: mine,
          layer: 4,
          op: { kind: "modifyMight", amount },
          duration: "permanent",
        },
      ],
    });
    // The pit has 4 of yours (one unit): +2 makes 6, -9 makes it -5, so 0.
    expect(buildTableView(modify(2), defs, viewer).battlefields[1]!.yourMight).toBe(6);
    expect(buildTableView(modify(-9), defs, viewer).battlefields[1]!.yourMight).toBe(0);
  });
});

describe("gear attached to a unit (#618)", () => {
  const gearCombat = () => {
    const { defs, viewer } = SCENARIOS["gear-combat"];
    const state = createScenarioController("gear-combat").getState();
    return buildTableView(projectState(state, viewer), defs, viewer);
  };

  it("rides on its unit and leaves the battlefield's loose gear", () => {
    const view = gearCombat();
    const pit = view.battlefields.find((b) => b.yourUnits.some((u) => u.id === "c83"))!;
    const unit = pit.yourUnits.find((u) => u.id === "c83")!;
    expect(unit.equipped?.map((g) => [g.id, g.name])).toEqual([["c113", "Long Sword"]]);
    expect(pit.gear.map((g) => g.id)).not.toContain("c113");
    expect(unit.label).toMatch(/, with Long Sword attached$/);
  });

  it("keeps unattached gear at the Base, and units without gear carry none", () => {
    const view = gearCombat();
    expect(view.you.base.map((c) => c.name)).toContain("Doran's Shield");
    const others = view.battlefields.flatMap((b) => [...b.yourUnits, ...b.opponentUnits]);
    expect(others.filter((u) => u.id !== "c83").every((u) => u.equipped === undefined)).toBe(true);
  });
});

// #642: 1440x900 board with a crowded battlefield and Recruit tokens.
describe("board-1440 preview", () => {
  const view = () => {
    const { state, defs, viewer } = projectedPreview("board-1440");
    return { view: buildTableView(state, defs, viewer), state };
  };

  it("keeps every card accounted for", () => {
    const { state } = tablePreview("board-1440");
    expect(() => assertConservation(state)).not.toThrow();
  });

  it("puts 5 opponent units on the second battlefield and none of yours", () => {
    const bf = view().view.battlefields[1]!;
    expect(bf.opponentUnits).toHaveLength(5);
    expect(bf.yourUnits).toHaveLength(0);
  });

  it("shows a Recruit token with the art of its print, ready and exhausted", () => {
    const recruits = view().view.opponent.base.filter((card) => card.name === "Recruit");
    expect(recruits.map((card) => card.exhausted)).toEqual([false, true]);
    for (const card of recruits) {
      expect(card.imageUrl).toBe(findCatalogCard("Recruit // Buff")!.imageUrl);
      expect(card.might?.effective).toBe(1);
    }
  });
});

// #754: tokens without a print (Sand Soldier, Tentacle, Shadow Clone, Ionian) are marked as
// tokens so the table draws the placeholder with their name, type and Might.
describe("token-board preview (#754)", () => {
  const cards = () => {
    const { state, defs, viewer } = projectedPreview("token-board");
    const view = buildTableView(state, defs, viewer);
    return { state, view, all: [...view.you.base, ...view.opponent.base] };
  };

  it("keeps every card accounted for", () => {
    expect(() => assertConservation(tablePreview("token-board").state)).not.toThrow();
  });

  it("marks printless tokens with name, Might and tags, and no art", () => {
    const { all } = cards();
    for (const [name, might, tag] of [
      ["Sand Soldier", 2, "Shurima"],
      ["Tentacle", 1, "Bilgewater"],
      ["Shadow Clone", 0, undefined],
      ["Ionian", 1, "Ionian"],
    ] as const) {
      const card = byName(all, name);
      expect(card.token, name).toBe(true);
      expect(card.imageUrl, name).toBeNull();
      expect(card.might?.effective, name).toBe(might);
      if (tag) expect(card.tags, name).toContain(tag);
    }
  });

  it("keeps the print for a token that has one, and flags it as a token", () => {
    const recruit = byName(cards().all, "Recruit");
    expect(recruit.token).toBe(true);
    expect(recruit.imageUrl).toBe(findCatalogCard("Recruit // Buff")!.imageUrl);
  });

  it("does not flag a deck card as a token", () => {
    const { state, defs, viewer } = projectedPreview("full-board");
    const view = buildTableView(state, defs, viewer);
    expect(view.you.hand.every((card) => !card.token)).toBe(true);
  });

  it("gives Shadow Clone its rules text for the preview", () => {
    expect(byName(cards().all, "Shadow Clone").rulesText.join(" ")).toContain("[Assault 4]");
  });

  it("gives every printless token the art of the card that creates it as a backdrop (#865)", () => {
    const { all } = cards();
    for (const [name, creator] of [
      ["Sand Soldier", "Azir - Emperor of the Sands"],
      ["Tentacle", "Illaoi - Prophet of the Great Kraken"],
      ["Shadow Clone", "Zed - From the Shadows"],
      ["Ionian", "Conflicted Conscript"],
    ] as const) {
      const card = byName(all, name);
      expect(card.imageUrl, name).toBeNull();
      expect(backdropOf(card), name).toBe(findCatalogCard(creator)!.imageUrl);
      expect(backdropOf(card), name).toContain("images.rifthunt.com/cards/large/");
    }
  });

  it("keeps the printed art of a printed token and no backdrop on a deck card (#865)", () => {
    const recruit = byName(cards().all, "Recruit");
    expect(recruit.imageUrl).toBe(findCatalogCard("Recruit // Buff")!.imageUrl);
    expect(backdropOf(recruit) ?? null).toBeNull();
    const { state, defs, viewer } = projectedPreview("full-board");
    const view = buildTableView(state, defs, viewer);
    expect([...view.you.hand, ...view.you.base].every((card) => backdropOf(card) == null)).toBe(
      true,
    );
  });
});
