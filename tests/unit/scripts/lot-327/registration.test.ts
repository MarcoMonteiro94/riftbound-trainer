import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

/** UNL/body+order+calm lote 2 (#327): 19 cartas expressáveis na DSL atual. */
const LOT = [
  "Demacian Diplomat",
  "Disposal Order",
  "Gemhand Hunter",
  "Gentle Gemdragon",
  "Hunter's Machete",
  "Irresistible Faefolk",
  "Master Yi - Tempered",
  "Nilah - Joyful Ascetic",
  "Targonian Visionary",
  "Towering Combatant",
  "Poppy - Keeper of the Hammer",
  "Master Yi - Wuju Master",
  "Bandle Soldier",
  "Black Rose Dignitary",
  "Carrion Dredger",
  "Crimson Pigeons",
  "Divining Shells",
  "Enthralling Protector",
  "Heroic Charge",
];

/** Cards blocked by engine gaps (issue #415). */
const EXCLUDED = ["Kinkou Initiate"];

describe("UNL/body+order+calm lot 2 (#327): registry and rules support", () => {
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

  it("leaves the cards blocked by engine gaps out until #415 is done", () => {
    for (const name of EXCLUDED) {
      expect(hasRulesScript(name), name).toBe(false);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(false);
    }
  });

  it("replays deterministically and keeps hidden hands hidden", () => {
    const diplomat = free("Demacian Diplomat");
    const gemdragon = free("Gentle Gemdragon");
    const gust = free("Gust");
    const defs = defsOf(diplomat, gemdragon, gust);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [diplomat.id, gust.id],
            mainDeck: Array<string>(6).fill(gust.id),
          },
          p2: { mainDeck: Array<string>(6).fill(gust.id) },
        },
        defs,
      );
      game.play(diplomat.id);
      resolveAll(game);
      const opponent = projectState(game.state, "p2");
      for (const handle of opponent.players.p1.hand) {
        expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
      }
      for (const real of game.state.players.p1.hand) {
        expect(opponent.cards[real]).toBeUndefined();
      }
      expect(namedIn(game, "p1", "base", diplomat.id)).toHaveLength(1);
      expect(game.state.players.p1.xp).toBe(1);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
