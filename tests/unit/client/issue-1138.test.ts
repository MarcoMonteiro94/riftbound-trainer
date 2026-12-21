import { describe, expect, it } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards/catalog";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import {
  cardInstanceId,
  chainItemId,
  type CardDefinitionMap,
  type ChainItem,
  type GameState,
  type PendingDecision,
} from "@/lib/sim/engine";
import { isWeaponmasterChoice, objectBounds, objectsPrompt, objectsSource } from "@/lib/sim/client";

/**
 * #1138: with two triggers of the same player ordered together (`orderItems`), both
 * items sit on the Chain as pending. The oldest is finalized first, so the source of
 * its cost/target prompt is that oldest pending item, not the newest item on top.
 */

const def = (name: string) => toCardDefinition(findCatalogCard(name)!, CARD_OVERRIDES, {});
const nasus = def("Nasus - Curator of the Sands");
const empyrean = def("The Empyrean");
const rune = def("Mind Rune");
const defs: CardDefinitionMap = {
  [nasus.id]: nasus,
  [empyrean.id]: empyrean,
  [rune.id]: rune,
};

const NASUS_CARD = cardInstanceId("nasus-card");
const EMPYREAN_CARD = cardInstanceId("empyrean-card");
const RUNE_CARD = cardInstanceId("rune-card");
const RUNE_CARD_2 = cardInstanceId("rune-card-2");

const item = (id: string, sourceId: typeof NASUS_CARD, abilityId: string): ChainItem =>
  ({
    id: chainItemId(id),
    kind: "ability",
    controller: "p1",
    status: "pending",
    sourceId,
    abilityId,
    origin: "triggered",
  }) as unknown as ChainItem;

const orderedTriggers = () => {
  const cards = {
    [NASUS_CARD]: { defId: nasus.id },
    [EMPYREAN_CARD]: { defId: empyrean.id },
    [RUNE_CARD]: { defId: rune.id },
    [RUNE_CARD_2]: { defId: rune.id },
  } as unknown as GameState["cards"];
  const chain: GameState["chain"] = {
    items: [item("i1", NASUS_CARD, "onHighCostPlay"), item("i2", EMPYREAN_CARD, "onPlay")],
    priority: null,
    passes: [],
  };
  return { cards, chain };
};

const chooseRunes = (params: PendingDecision["params"] = { min: 0, max: 2, action: "ready" }) =>
  ({
    id: "d1",
    seat: "p1",
    kind: "chooseObjects",
    options: [RUNE_CARD, RUNE_CARD_2],
    params,
    resume: {},
  }) as unknown as PendingDecision;

describe("objectsSource names the oldest pending trigger being finalized (#1138)", () => {
  it("uses Nasus, the oldest pending item, not The Empyrean on top of the Chain", () => {
    const view = orderedTriggers();
    const decision = chooseRunes();
    expect(objectsSource(view, defs, decision)).toBe("Nasus - Curator of the Sands");
    expect(
      objectsPrompt(decision, objectBounds(decision), objectsSource(view, defs, decision), "rune"),
    ).toBe("Nasus - Curator of the Sands: ready up to 2 runes");
  });

  it("keeps the resolving item and the card being played as the source when present", () => {
    const view = orderedTriggers();
    const resolving = {
      ...view,
      chain: { ...view.chain, resolvingItem: chainItemId("i2") },
    };
    expect(objectsSource(resolving, defs, chooseRunes())).toBe("The Empyrean");
    expect(objectsSource(view, defs, chooseRunes({ source: EMPYREAN_CARD }))).toBe("The Empyrean");
  });

  it("returns no source when no item is resolving and none is pending", () => {
    const view = orderedTriggers();
    const empty = { ...view, chain: { ...view.chain, items: [] } };
    expect(objectsSource(empty, defs, chooseRunes())).toBeNull();
  });

  it("reads the Weaponmaster ability of the oldest pending trigger as well (#762)", () => {
    const { cards } = orderedTriggers();
    const withItems = (items: readonly ChainItem[]) => ({
      cards,
      chain: { items, priority: null, passes: [] } as GameState["chain"],
    });
    const weaponmaster = item("i1", NASUS_CARD, "kw:weaponmaster:0");
    const other = item("i2", EMPYREAN_CARD, "onPlay");
    const decision = chooseRunes({ min: 1, max: 1 });
    expect(isWeaponmasterChoice(withItems([weaponmaster, other]), decision)).toBe(true);
    expect(isWeaponmasterChoice(withItems([other, weaponmaster]), decision)).toBe(false);
  });
});
