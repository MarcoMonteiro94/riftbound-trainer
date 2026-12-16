import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { def, defsOf, makeGame, namedIn, resolveAll, setPool } from "./helpers";

/**
 * UNL+VEN/fury+chaos+body+order+calm+mind+colorless lote 2 (#339).
 *
 * Fora do lote por lacunas de DSL/engine (#481): Mageseeker
 * Investigator, Spiderling, Riven - Shattered, Kayle - Justified, Decree of
 * Insight, Temporal Breach e Heisho, Shell of the World.
 */
const LOT = [
  "Alpha Strike",
  "Rift Herald",
  "Scrutinizing Sergeant",
  "Daisy!",
  "Friendship",
  "Lillia - Bashful Bloom",
  "Petal Pixie",
  "Baccai Sandspinner",
  "Consuming Curse",
  "Renekton - Butcher of the Sands",
  "Illaoi - Prophet of the Great Kraken",
  "Kharox",
  "Shadowblade Lurker",
  "Tail-Cloaked Matriarch",
  "Frostcoat Mother",
  "Grumpy Rockbear",
  "Plaza Guardian",
];

describe("lot #339: registry and rules support", () => {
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
    const illaoi = def("Illaoi - Prophet of the Great Kraken");
    const poro = def("Daring Poro");
    const defs = defsOf(illaoi, poro);
    const run = () => {
      const game = makeGame(
        {
          p1: { hand: [illaoi.id, poro.id], mainDeck: Array<string>(6).fill(poro.id) },
          p2: { hand: [poro.id], mainDeck: Array<string>(6).fill(poro.id) },
        },
        defs,
      );
      setPool(game, 6);
      game.play(illaoi.id);
      resolveAll(game);
      const opponent = projectState(game.state, "p2");
      for (const handle of opponent.players.p1.hand) {
        expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
      }
      expect(opponent.cards[game.state.players.p1.hand[0]!]).toBeUndefined();
      expect(namedIn(game, "p1", "base", illaoi.id)).toHaveLength(1);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
