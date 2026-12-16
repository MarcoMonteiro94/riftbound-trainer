import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

/**
 * OGN+OPP+SFD+UNL+VEN/fury+chaos+body+order+calm+mind lote 1 (#343). As doze
 * cartas já cobertas por issues de engine (Mindsplitter, Sabotage, Defy,
 * Mystic Reversal, Ashe - Focused, Hard Bargain, Not So Fast, Abandon,
 * Insightful Investigator, Repulse, Scuttle Crab e Decree of Strength) mantêm
 * os scripts e testes das issues originais; este lote acrescenta as dez
 * restantes.
 */
const LOT = [
  "Shakedown",
  "Mindsplitter",
  "Sabotage",
  "Defy",
  "Mystic Reversal",
  "Wind Wall",
  "Mushroom Pouch",
  "Ashe - Focused",
  "Draven - Audacious",
  "Hard Bargain",
  "Not So Fast",
  "Monster Harpoon",
  "Abandon",
  "Existential Dread",
  "Insightful Investigator",
  "Walking Roost",
  "Call to Battle",
  "Repulse",
  "Flurry of Feathers",
  "Scuttle Crab",
  "Decree of Strength",
  "Crumbling Sands",
];

describe("lot #343: registry and rules support", () => {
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
    const roost = free("Walking Roost");
    const poro = free("Daring Poro");
    const defs = defsOf(roost, poro);
    const run = () => {
      const game = makeGame(
        {
          p1: { hand: [roost.id, poro.id], mainDeck: Array<string>(6).fill(poro.id) },
          p2: { hand: [poro.id], mainDeck: Array<string>(6).fill(poro.id) },
        },
        defs,
      );
      game.play(roost.id);
      resolveAll(game);
      const opponent = projectState(game.state, "p2");
      for (const handle of opponent.players.p1.hand) {
        expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
      }
      expect(opponent.cards[game.state.players.p1.hand[0]!]).toBeUndefined();
      expect(namedIn(game, "p1", "base", roost.id)).toHaveLength(1);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
