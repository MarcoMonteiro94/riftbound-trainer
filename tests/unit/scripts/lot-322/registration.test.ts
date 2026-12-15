import { describe, expect, it } from "vitest";
import { findCatalogCard, hasRulesScript, cardRulesSupport } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { buildScriptMap } from "@/lib/sim/scripts";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

/** Lote SFD/order lote 3 (#322): 18 cartas expressáveis na DSL atual. */
const LOT = [
  "Blade of the Ruined King",
  "Blood Money",
  "Bonds of Strength",
  "Corina Veraza",
  "Eminent Benefactor",
  "Guards!",
  "Honest Broker",
  "Renata Glasc - Industrialist",
  "Royal Guard",
  "Sacred Shears",
  "Sandshifter",
  "Trove Golem",
  "Trusty Ramhound",
  "Undertitan",
  "Vanguard Armory",
  "Xin Zhao - Vigilant",
  "Rally the Troops",
];

describe("lot #322: registry and rules support", () => {
  it("every script passes buildScriptMap and is registered by name", () => {
    const modules = CARD_SCRIPT_MODULES.filter((module) =>
      LOT.includes((module as { name: string }).name),
    );
    expect(modules).toHaveLength(LOT.length);
    expect(Object.keys(buildScriptMap(modules)).sort()).toEqual([...LOT].sort());
    for (const name of LOT) expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
  });

  it("rules-support marks every card of the lot Trainer-ready", () => {
    for (const name of LOT) {
      const card = findCatalogCard(name)!;
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(card), name).toBe(true);
    }
  });

  it("replays deterministically and keeps hidden hands hidden", () => {
    const guards = free("Guards!");
    const sergeant = free("Vanguard Sergeant");
    const defs = defsOf(guards, sergeant);
    const run = () => {
      const game = makeGame({ p1: { hand: [guards.id, sergeant.id], base: [sergeant.id] } }, defs);
      game.play(guards.id);
      resolveAll(game);
      const view = projectState(game.state, "p2");
      expect(view.players.p1.hand.every((id) => view.cards[id]!.defId === HIDDEN_DEF_ID)).toBe(
        true,
      );
      expect(namedIn(game, "p1", "base", "token:Sand Soldier")).toHaveLength(1);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
