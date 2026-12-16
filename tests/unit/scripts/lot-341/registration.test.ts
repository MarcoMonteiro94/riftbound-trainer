import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { def, defsOf, free, makeGame, namedIn, resolveAll, setPool } from "./helpers";

/**
 * UNL+VEN/fury+chaos+body+order+calm+mind+colorless lote 3 (#341).
 *
 * Fora do lote por lacunas de DSL/engine (#487): Elder Dragon, Galio -
 * Indefatigable, Alpha Wildclaw, Vilemaw, Gangplank - Naval, Sacred Protector,
 * Esteemed Hierophant, Ol' Poro e Mel - Newly Awakened.
 */
const LOT = [
  "Vex - Apathetic",
  "Determined Sentry",
  "Tactical Retreat",
  "Master Yi - Unstoppable",
  "Lilting Lullaby",
  "Altar of Blood",
  "Decree of Rage",
  "Dune Surfer",
  "Ambessa - The Wolf",
  "Fallen Feline",
  "Ki Barrier",
  "Akali - Silent",
  "Twilight Shroud",
  "Otterpus",
];

describe("lot #341: registry and rules support", () => {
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
    const vex = free("Vex - Apathetic");
    const poro = free("Daring Poro");
    const defs = defsOf(vex, poro);
    const run = () => {
      const game = makeGame(
        {
          p1: { hand: [vex.id, poro.id], mainDeck: Array<string>(6).fill(poro.id) },
          p2: { hand: [poro.id], mainDeck: Array<string>(6).fill(poro.id) },
        },
        defs,
      );
      setPool(game, 6);
      game.play(vex.id);
      resolveAll(game);
      const opponent = projectState(game.state, "p2");
      for (const handle of opponent.players.p1.hand) {
        expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
      }
      expect(opponent.cards[game.state.players.p1.hand[0]!]).toBeUndefined();
      expect(namedIn(game, "p1", "base", vex.id)).toHaveLength(1);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
    const sample = def("Vex - Apathetic");
    expect(sample.name).toBe("Vex - Apathetic");
  });
});
