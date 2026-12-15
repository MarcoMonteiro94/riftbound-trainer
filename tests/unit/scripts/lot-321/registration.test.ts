import { describe, expect, it } from "vitest";
import { findCatalogCard, hasRulesScript, cardRulesSupport } from "@/lib/sim/cards";
import { hashState, projectState, HIDDEN_DEF_ID } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { buildScriptMap } from "@/lib/sim/scripts";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

/** Lote SFD/chaos+body+order+calm lote 2 (#321): 16 cartas expressáveis na DSL atual. */
const LOT = [
  "On the Hunt",
  "Defiant Dance",
  "Buhru Captain",
  "Combat Chef",
  "Dauntless Vanguard",
  "Direwing",
  "Hexdrinker",
  "Laurent Bladekeeper",
  "Petricite Monument",
  "Punch First",
  "Trinity Force",
  "Veteran Poro",
  "Warmog's Armor",
  "Yordle Explorer",
  "Azir - Sovereign",
  "B.F. Sword",
];

/** Cartas do lote bloqueadas por lacunas de engine (#399). */
const EXCLUDED = ["Here to Help", "Jax - Unrelenting"];

describe("lot #321: registry and rules support", () => {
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
    const punch = free("Punch First");
    const sergeant = free("Vanguard Sergeant");
    const defs = defsOf(punch, sergeant);
    const run = () => {
      const game = makeGame({ p1: { hand: [punch.id, sergeant.id], base: [sergeant.id] } }, defs);
      const [unit] = namedIn(game, "p1", "base", sergeant.id);
      game.play(punch.id);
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
