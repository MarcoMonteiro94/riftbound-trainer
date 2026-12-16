import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { defsOf, free, makeGame, namedIn, resolveAll, setPool } from "./helpers";

/**
 * SFD+UNL+VEN/fury+chaos+body+order+calm+mind+colorless lote 1 (#336), with the
 * Crescent Guardian, Stalking Wolf, Rampage and Dragon Roost engine gaps (#454).
 */
const LOT = [
  "Atakhan",
  "Bard - Mercurial",
  "Conscription",
  "Crescent Guardian",
  "Dragon Roost",
  "Gust Monk",
  "Heedless Resurrection",
  "Masa, Crashing Thunder",
  "Nami - Headstrong",
  "Pyke - Dockside Butcher",
  "Rampage",
  "Ruthless Strike",
  "Sacrifice",
  "Safety Inspector",
  "Stalking Wolf",
  "Zed - From the Shadows",
];

describe("lot #336: registry and rules support", () => {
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
    const pyke = free("Pyke - Dockside Butcher");
    const poro = free("Daring Poro");
    const gust = free("Gust");
    const defs = defsOf(pyke, poro, gust);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [pyke.id, poro.id],
            mainDeck: Array<string>(6).fill(gust.id),
          },
          p2: { hand: [gust.id], mainDeck: Array<string>(6).fill(gust.id) },
        },
        defs,
      );
      setPool(game, 3, { fury: 1 });
      game.play(pyke.id);
      game.decide(true);
      resolveAll(game);
      const opponent = projectState(game.state, "p2");
      for (const handle of opponent.players.p1.hand) {
        expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
      }
      expect(opponent.cards[game.state.players.p1.hand[0]!]).toBeUndefined();
      expect(namedIn(game, "p1", "base", pyke.id)).toHaveLength(1);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
