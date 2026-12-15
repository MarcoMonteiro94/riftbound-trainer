import { describe, expect, it } from "vitest";
import { findCatalogCard, hasRulesScript, cardRulesSupport } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { buildScriptMap } from "@/lib/sim/scripts";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

/** Lote OPP+SFD fury+mind lote 1 (#319): 17 cartas expressáveis na DSL atual. */
const LOT = [
  "Gustwalker",
  "Icevale Archer",
  "Production Surge",
  "World Atlas",
  "Armed Assailant",
  "Assembly Rig",
  "Blood Rush",
  "Bushwhack",
  "Detonate",
  "Dunebreaker",
  "Eager Drakehound",
  "Ferrous Forerunner",
  "Long Sword",
  "Piercing Light",
  "Recurve Bow",
  "Sentinel Adept",
  "Skyfall of Areion",
];

/** Cartas do lote que dependem de lacunas de engine (#391). */
const EXCLUDED = ["Perched Grimwyrm", "Rek'Sai - Breacher", "Rengar - Pouncing", "Sudden Storm"];

describe("lot #319: registry and rules support", () => {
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

  it("leaves the cards blocked by engine gaps out of the lot", () => {
    for (const name of EXCLUDED) {
      expect(hasRulesScript(name), name).toBe(false);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(false);
    }
  });

  it("replays deterministically and keeps hidden hands hidden", () => {
    const rush = free("Blood Rush");
    const archer = free("Icevale Archer");
    const sergeant = free("Vanguard Sergeant");
    const defs = defsOf(rush, archer, sergeant);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [rush.id, archer.id],
            base: [sergeant.id],
          },
        },
        defs,
      );
      const [unit] = namedIn(game, "p1", "base", sergeant.id);
      game.play(rush.id);
      if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([unit!]);
      if (game.state.pendingDecision?.kind === "yesNo") game.decide(false);
      resolveAll(game);
      const view = projectState(game.state, "p2");
      expect(view.players.p1.hand.every((id) => view.cards[id]!.defId === HIDDEN_DEF_ID)).toBe(
        true,
      );
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
