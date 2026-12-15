import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll } from "./helpers";

/** SFD/calm+mind lote 5 (#324). */
const LOT = [
  "Forgefire Cape",
  "Rabadon's Deathcrown",
  "Shurelya's Requiem",
  "Aspiring Engineer",
  "Breakneck Mech",
  "Bubble Bot",
  "Chemtech Cask",
  "Dropboarder",
  "Experimental Hexplate",
  "Forecaster",
  "Frigid Touch",
  "Plundering Poro",
  "Premonition",
  "Renata Glasc - Mastermind",
  "Rocket Barrage",
  "Rumble - Scrapper",
  "Wages of Pain",
];

/** Cards blocked by engine gaps (issue #406). */
const EXCLUDED = ["Bellows Breath", "Prize of Progress", "The Zero Drive"];

describe("SFD/calm+mind lot 5 (#324): registry and rules support", () => {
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

  it("leaves the cards blocked by engine gaps out until #406 is done", () => {
    for (const name of EXCLUDED) {
      expect(hasRulesScript(name), name).toBe(false);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(false);
    }
  });

  it("replays a lot scenario deterministically and keeps hidden hands hidden", () => {
    const wages = free("Wages of Pain");
    const prem = free("Premonition");
    const sergeant = free("Vanguard Sergeant");
    const gust = free("Gust");
    const defs = defsOf(wages, prem, sergeant, gust);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [wages.id, prem.id, gust.id],
            mainDeck: Array<string>(6).fill(gust.id),
          },
          p2: { base: [sergeant.id], mainDeck: Array<string>(6).fill(gust.id) },
        },
        defs,
      );
      const [target] = namedIn(game, "p2", "base", sergeant.id);
      placeAt(game, 0, "p2", [target!]);
      game.play(wages.id);
      resolveAll(game);
      game.play(prem.id);
      resolveAll(game);
      const opponent = projectState(game.state, "p2");
      for (const handle of opponent.players.p1.hand) {
        expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
      }
      for (const real of game.state.players.p1.hand) {
        expect(opponent.cards[real]).toBeUndefined();
      }
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
