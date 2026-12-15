import { describe, expect, it } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards";
import { hashState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { defsOf, free, makeGame, resolveAll } from "./helpers";

const FROM_368 = [
  "Blitzcrank - Impassive",
  "Charm",
  "Last Stand",
  "Lee Sin - Ascetic",
  "Siphon Power",
  "Stand United",
  "Zenith Blade",
];

const UNLOCKED_FROM_LOT_6 = [
  "Ahri - Inquisitive",
  "Blastcone Fae",
  "Orb of Regret",
  "Smoke Screen",
  "Stupefy",
  "Thousand-Tailed Watcher",
];

const LOT = [...FROM_368, ...UNLOCKED_FROM_LOT_6];

describe("cards #368: registry and rules support", () => {
  it("registers every script by its canonical name and passes buildScriptMap", () => {
    const modules = CARD_SCRIPT_MODULES.filter((module) =>
      LOT.includes((module as { name: string }).name),
    );
    expect(modules).toHaveLength(LOT.length);
    expect(Object.keys(buildScriptMap(modules)).sort()).toEqual([...LOT].sort());
    for (const name of LOT) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      expect(findCatalogCard(name), name).toBeDefined();
    }
  });

  it("marks every card Trainer-ready in rules-support", async () => {
    const { cardRulesSupport, hasRulesScript } = await import("@/lib/sim/cards");
    for (const name of LOT) {
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });

  it("replays a card of the lot to the same state", () => {
    const stand = free("Stand United");
    const sergeant = free("Vanguard Sergeant");
    const defs = defsOf(stand, sergeant);
    const run = () => {
      const game = makeGame({ p1: { hand: [stand.id], base: [sergeant.id] } }, defs);
      game.play(stand.id);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
