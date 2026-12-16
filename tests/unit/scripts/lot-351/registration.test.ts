import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { def, defsOf, free, makeGame, namedIn, resolveAll, setPool } from "./helpers";

/**
 * SFD+UNL+VEN/chaos+body+order+calm+colorless lote 3 (#351).
 *
 * Fora do lote por lacunas de DSL/engine (#511): Arachnoid Horror e Keeper of
 * Law.
 */
const LOT = [
  "Azir - Ascendant",
  "Jax - Unmatched",
  "Lonely Poro",
  "Isolate",
  "Kha'Zix - Mutating Horror",
  "Monch",
  "Tricksy Tentacles",
  "Forbidding Waste",
  "Disciple of Shen",
  "Kennen - Keeper of Balance",
  "Shen - Leader of the Kinkou Order",
  "Shadow Dash",
  "Shen - Scourge of Shadows",
];

describe("lot #351: registry and rules support", () => {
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
    const monch = free("Monch");
    const poro = free("Daring Poro");
    const defs = defsOf(monch, poro);
    const run = () => {
      const game = makeGame(
        {
          p1: { hand: [monch.id, poro.id], mainDeck: Array<string>(6).fill(poro.id) },
          p2: { hand: [poro.id], mainDeck: Array<string>(6).fill(poro.id) },
        },
        defs,
      );
      setPool(game, 6);
      game.play(monch.id);
      resolveAll(game);
      const opponent = projectState(game.state, "p2");
      for (const handle of opponent.players.p1.hand) {
        expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
      }
      expect(opponent.cards[game.state.players.p1.hand[0]!]).toBeUndefined();
      expect(namedIn(game, "p1", "base", monch.id)).toHaveLength(1);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
    const sample = def("Monch");
    expect(sample.name).toBe("Monch");
  });
});
