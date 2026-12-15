import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { buildScriptMap } from "@/lib/sim/scripts";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

/** Lote SFD+UNL/fury+colorless lote 1 (#325): 22 cartas expressíveis na DSL atual. */
const LOT = [
  "Emperor's Dais",
  "Gold // Buff",
  "Hall of Legends",
  "Power Nexus",
  "Sunken Temple",
  "The Papertree",
  "Treasure Hoard",
  "Veiled Temple",
  "Blighted Battleaxe",
  "Grim Apothecary",
  "Inferna",
  "Inviolus Vox",
  "Jhin - Murderous Artist",
  "Lord Broadmane",
  "Mischievous Marai",
  "Rengar - Unseen",
  "Sharkling",
  "Towering Pairofant",
  "Undying Legion",
  "Vault Breaker",
  "Vi - Hotheaded",
  "Xerath - Freed",
];

/** Cartas do lote bloqueadas por lacunas de engine (#410). */
const EXCLUDED = ["Forge of the Fluft", "Marai Spire", "Ornn's Forge", "Fresh Beans", "Square Up"];

describe("lot #325: registry and rules support", () => {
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
    const vault = free("Vault Breaker");
    const sergeant = free("Vanguard Sergeant");
    const defs = defsOf(vault, sergeant);
    const run = () => {
      const game = makeGame({ p1: { hand: [vault.id, sergeant.id], base: [sergeant.id] } }, defs);
      const [unit] = namedIn(game, "p1", "base", sergeant.id);
      game.play(vault.id);
      if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([unit!]);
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
