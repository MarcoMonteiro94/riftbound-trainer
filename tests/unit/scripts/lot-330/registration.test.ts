import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

/** UNL+VEN/fury+chaos+colorless lot 1 (#330): cards expressible in the current DSL. */
const LOT = [
  "Amateur Recital",
  "Black Flame Altar",
  "Dusk Rose Lab",
  "Gardens of Becoming",
  "Vaults of Helia",
  "Baccai Reaper",
  "Brittle Steel",
  "Eclipse Dragon",
  "Pendulum Blade",
  "Perfect Execution",
  "Punching Poro",
  "Rage Amplifier",
  "Renekton - Rage Fueled",
  "Shadow Fiend",
  "Twilight Reveler",
  "Death Mark",
];

/** Cards that were blocked by engine gaps and shipped with issue #425. */
const UNBLOCKED_BY_425 = [
  "Abandoned Hall",
  "Ripper's Bay",
  "Valley of Idols",
  "Akali - Deadly Weapon",
  "Forsaken Baccai",
  "Oasis Raider",
  "Shadow Assassin",
  "Zed - Master of Shadows",
];

describe("UNL+VEN/fury+chaos+colorless lot 1 (#330): registry and rules support", () => {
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

  it("registers the cards unblocked by issue #425 and marks them Trainer-ready", () => {
    for (const name of UNBLOCKED_BY_425) {
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });

  it("replays deterministically and keeps hidden hands hidden", () => {
    const mark = free("Death Mark");
    const gust = free("Gust");
    const defs = defsOf(mark, gust);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [mark.id, gust.id],
            mainDeck: Array<string>(6).fill(gust.id),
          },
          p2: { mainDeck: Array<string>(6).fill(gust.id) },
        },
        defs,
      );
      game.play(mark.id);
      resolveAll(game);
      const opponent = projectState(game.state, "p2");
      for (const handle of opponent.players.p1.hand) {
        expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
      }
      for (const real of game.state.players.p1.hand) {
        expect(opponent.cards[real]).toBeUndefined();
      }
      expect(namedIn(game, "p1", "base", "token:Shadow Clone")).toHaveLength(1);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
