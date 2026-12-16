import { describe, expect, it } from "vitest";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { defsOf, free, makeGame, namedIn, resolveAll, setPool } from "./helpers";

/**
 * SFD+UNL+VEN/fury+chaos+body+order+mind/colorless lote 2 (#348), with Riposte
 * and Deathgrip already covered by the E11 engine issue (#303).
 *
 * The six cards that were out of the lot for DSL/engine gaps are covered by
 * #497: Gearhead, Temporal Portal, Imposing Challenger, The Academy,
 * Kennen - Storm of Shuriken and Noxian Demolitionist.
 */
const LOT = [
  "Strike Down",
  "Riposte",
  "Deathgrip",
  "Clash of Giants",
  "Kha'Zix - Evolving Hunter",
  "Morgana - Vindictive",
  "Forgotten Relic",
  "Dame the Despoiler",
  "Repair Specialist",
  "Public Execution",
  "Ambessa - Respected and Feared",
] as const;

describe("lot #348: registry, rules support, replay and hidden information", () => {
  it("every script passes buildScriptMap and is registered by name", () => {
    const modules = CARD_SCRIPT_MODULES.filter((module) =>
      (LOT as readonly string[]).includes((module as { name: string }).name),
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
    const repair = free("Repair Specialist");
    const poro = free("Daring Poro");
    const defs = defsOf(repair, poro);
    const run = () => {
      const game = makeGame(
        {
          p1: { hand: [repair.id, poro.id], mainDeck: Array<string>(6).fill(poro.id) },
          p2: { hand: [poro.id], mainDeck: Array<string>(6).fill(poro.id) },
        },
        defs,
      );
      setPool(game, 6);
      game.play(repair.id);
      resolveAll(game);
      const opponent = projectState(game.state, "p2");
      for (const handle of opponent.players.p1.hand) {
        expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
      }
      expect(opponent.cards[game.state.players.p1.hand[0]!]).toBeUndefined();
      expect(namedIn(game, "p1", "base", repair.id)).toHaveLength(1);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
