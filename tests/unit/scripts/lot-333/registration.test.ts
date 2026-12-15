import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

/** VEN/calm+mind lot 3 (#333): 13 of the 17 cards; the other 4 wait on engine gaps (#433). */
const LOT = [
  "Nasus - Ascended",
  "Resonating Strike",
  "Serene Ascetic",
  "Steel Paws",
  "Siphoning Strike",
  "Applied Researchers",
  "Apprentice Mage",
  "Bottled Constellation",
  "Clairvoyance",
  "Cloud Drake",
  "Covert Informant",
  "Dredge Up",
  "Hextech Formula",
];

const WAITING_ON_ENGINE = [
  "Sanction",
  "Sandstone Chimera",
  "Tomb-Raider Barbara",
  "Nasus - Curator of the Sands",
];

describe("lot #333: registry and rules support", () => {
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

  it("leaves the cards waiting on engine gaps (#433) out of the registry", () => {
    for (const name of WAITING_ON_ENGINE) {
      expect(hasRulesScript(name), name).toBe(false);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(false);
    }
  });

  it("replays deterministically and keeps hidden hands hidden", () => {
    const dredge = free("Dredge Up");
    const drake = free("Cloud Drake");
    const gust = free("Gust");
    const defs = defsOf(dredge, drake, gust);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [dredge.id, drake.id],
            mainDeck: Array<string>(6).fill(gust.id),
          },
          p2: { mainDeck: Array<string>(6).fill(gust.id) },
        },
        defs,
      );
      game.play(dredge.id);
      resolveAll(game);
      expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
      const opponent = projectState(game.state, "p2");
      for (const handle of opponent.players.p1.hand) {
        expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
      }
      expect(opponent.cards[game.state.players.p1.hand[0]!]).toBeUndefined();
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
