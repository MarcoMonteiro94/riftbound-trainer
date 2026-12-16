import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { defsOf, free, makeGame, namedIn, resolveAll, setPool } from "./helpers";

/**
 * OGS+OGN+SFD+UNL/fury+chaos+body+order+calm+mind+colorless lote 1 (#340).
 * Nine cards are out of the batch while their engine gaps stay open in the
 * engine issue (#484): Master Yi - Wuju Bladesman, Noxus Saboteur, Unyielding Spirit,
 * Mageseeker Warden, Mask of Foresight, Ezreal - Dashing, Forgotten Monument,
 * Rockfall Path and Maduli the Gatekeeper.
 */
const LOT = [
  "Brynhir Thundersong",
  "Sett - The Boss",
  "Caitlyn - Patrolling",
  "Zhonya's Hourglass",
  "Bandle Tree",
  "Vilemaw's Lair",
  "Minotaur Reckoner",
  "Fiora - Peerless",
  "Ruin Runner",
  "Counter Strike",
  "Soraka - Wanderer",
  "Tianna Crownguard",
  "Lotus Trap",
  "Smite",
  "Baron Nashor",
];

describe("lot #340: registry and rules support", () => {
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
    const seraphine = free("Brynhir Thundersong");
    const poro = free("Daring Poro");
    const gust = free("Gust");
    const defs = defsOf(seraphine, poro, gust);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [seraphine.id, poro.id],
            mainDeck: Array<string>(6).fill(gust.id),
          },
          p2: { hand: [gust.id], mainDeck: Array<string>(6).fill(gust.id) },
        },
        defs,
      );
      setPool(game, 6);
      game.play(seraphine.id);
      resolveAll(game);
      const opponent = projectState(game.state, "p2");
      for (const handle of opponent.players.p1.hand) {
        expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
      }
      expect(opponent.cards[game.state.players.p1.hand[0]!]).toBeUndefined();
      expect(namedIn(game, "p1", "base", seraphine.id)).toHaveLength(1);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
