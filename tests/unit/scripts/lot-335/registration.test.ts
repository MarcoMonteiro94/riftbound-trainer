import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

/**
 * OGN+OPP+SFD/fury+chaos+body+order+calm+mind lote B (#335): the 12 cards
 * expressible in the current DSL. Kraken Hunter, Commander Ledros,
 * Akshan - Mischievous and Ezreal - Prodigy wait on engine gaps.
 */
const LOT = [
  "Brazen Buccaneer",
  "Wallop",
  "Call to Glory",
  "Cruel Patron",
  "Clockwork Keeper",
  "Meditation",
  "Blast Corps Cadet",
  "Sea Monkey",
  "Poppy - Defender of the Meek",
  "Frostcoat Cub",
  "Zaun Punk",
  "Legion Quartermaster",
];

describe("lot #335: registry and rules support", () => {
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
    const monkey = free("Sea Monkey");
    const gust = free("Gust");
    const defs = defsOf(monkey, gust);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [monkey.id, gust.id],
            mainDeck: Array<string>(6).fill(gust.id),
          },
          p2: { mainDeck: Array<string>(6).fill(gust.id) },
        },
        defs,
      );
      game.edit((draft) => void (draft.runePools.p1.energy = 1));
      game.play(monkey.id);
      game.decide(true);
      resolveAll(game);
      const opponent = projectState(game.state, "p2");
      for (const handle of opponent.players.p1.hand) {
        expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
      }
      expect(opponent.cards[game.state.players.p1.hand[0]!]).toBeUndefined();
      expect(namedIn(game, "p1", "base", monkey.id)).toHaveLength(1);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
