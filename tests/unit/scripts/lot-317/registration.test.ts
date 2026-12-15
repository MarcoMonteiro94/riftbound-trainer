import { describe, expect, it } from "vitest";
import { findCatalogCard, hasRulesScript, cardRulesSupport } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { buildScriptMap } from "@/lib/sim/scripts";
import { defsOf, free, makeGame, namedIn, resolveAll, settle } from "./helpers";

/** Lote OGN/OPP fury+chaos+mind+colorless lote 1 (#317): 19 cartas expressáveis na DSL atual. */
const LOT = [
  "Arena Kingpin",
  "Doran's Ring",
  "Fortified Position",
  "Gem Jammer",
  "Lunar Boon",
  "Mister Root",
  "Monastery of Hirana",
  "Reaver's Row",
  "Rumble - Mechanized Menace",
  "Scorchclaw",
  "Serrated Dirk",
  "Sigil of the Storm",
  "Sinister Poro",
  "Sprite // Buff",
  "Startipped Peak",
  "Targon's Peak",
  "Treasure Hunter",
  "Upstage Comedy",
  "Zaun Warrens",
];

/** Cartas do lote que dependem de lacunas de engine (issue #383). */
const EXCLUDED = ["Back-Alley Bar", "Harpoon Squad", "Reckoner's Arena", "The Dreaming Tree"];

describe("lot #317: registry and rules support", () => {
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

  it("leaves the cards blocked by engine gaps out until #383 is done", () => {
    for (const name of EXCLUDED) {
      expect(hasRulesScript(name), name).toBe(false);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(false);
    }
  });

  it("replays deterministically and keeps hidden hands hidden", () => {
    const boon = free("Lunar Boon");
    const hunter = free("Treasure Hunter");
    const gust = free("Gust");
    const defs = defsOf(boon, hunter, gust);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [boon.id, gust.id, gust.id],
            base: [hunter.id],
            mainDeck: Array<string>(6).fill(gust.id),
          },
          p2: { hand: [gust.id], mainDeck: Array<string>(6).fill(gust.id) },
        },
        defs,
      );
      const [first, second] = namedIn(game, "p1", "hand", gust.id);
      game.play(boon.id);
      settle(game);
      game.decide([first!]);
      resolveAll(game);
      expect(
        projectState(game.state, "p2").cards[projectState(game.state, "p2").players.p1.hand[0]!]!
          .defId,
      ).toBe(HIDDEN_DEF_ID);
      const view = projectState(game.state, "p2");
      expect(view.players.p1.hand.every((id) => view.cards[id]!.defId === HIDDEN_DEF_ID)).toBe(
        true,
      );
      expect(namedIn(game, "p1", "trash", gust.id).length).toBeGreaterThanOrEqual(1);
      void second;
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
