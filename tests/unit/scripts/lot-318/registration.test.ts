import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { defsOf, free, makeGame, namedIn, resolveAll, settle } from "./helpers";

/** Painel OPP/chaos+body+order+calm+mind lote 1 (#318). */
const LOT = [
  "Boneshiver",
  "Cloth Armor",
  "Doran's Blade",
  "Doran's Shield",
  "Dragonsoul Sage",
  "Downstage Dramatics",
  "Eye of the Herald",
  "Laurent Duelist",
  "Mosstomper",
  "Mutated Mouser",
  "Navori Scout",
  "Soul Sword",
  "Stellacorn Herder",
  "Ultrasoft Poro",
  "Voracious Gromp",
  "Yuumi - Magical Cat",
];

/** Cartas dependentes de lacunas de engine abertas em #387. */
const EXCLUDED = [
  "Sivir - Battle Mistress",
  "Irelia - Blade Dancer",
  "Fae Dragon",
  "Jax - Grandmaster At Arms",
  "Unsung Hero",
  "Lillia - Protector of Dreams",
  "Rengar - Trophy Hunter",
];

describe("OPP lot 1 (#318): registry and rules support", () => {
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

  it("leaves the cards blocked by engine gaps out until the engine supports them", () => {
    for (const name of EXCLUDED) {
      expect(hasRulesScript(name), name).toBe(false);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(false);
    }
  });

  it("replays a lot scenario deterministically and keeps hidden cards hidden", () => {
    const armor = free("Cloth Armor");
    const dramatics = free("Downstage Dramatics");
    const herder = free("Stellacorn Herder");
    const gust = free("Gust");
    const defs = defsOf(armor, dramatics, herder, gust);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [armor.id, dramatics.id],
            base: [herder.id],
            mainDeck: Array<string>(6).fill(gust.id),
          },
          p2: { mainDeck: Array<string>(4).fill(gust.id) },
        },
        defs,
      );
      const [gear] = namedIn(game, "p1", "hand", armor.id);
      const [unit] = namedIn(game, "p1", "base", herder.id);
      game.apply({ type: "playCard", seat: "p1", cardId: gear! });
      settle(game);
      if (game.state.pendingDecision) game.decide([unit]);
      resolveAll(game);
      expect(game.state.cards[unit!]!.attachments).toHaveLength(1);
      game.play(dramatics.id);
      resolveAll(game);
      const drawn = namedIn(game, "p1", "hand", gust.id)[0]!;
      expect(game.state.cards[drawn]!.defId).toBe(gust.id);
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
