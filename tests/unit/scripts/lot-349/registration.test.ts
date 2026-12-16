import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { defsOf, driveWith, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

/**
 * OGN+OPP+SFD+UNL+VEN/fury+chaos+body+order+calm+mind+colorless lote 4 (#349),
 * lote B. As cartas já cobertas pela issue de engine #304 (Astral Heron,
 * Darius - Trifarian, Frigid Jewel, Jhin - Meticulous Killer, Swain -
 * Visionary, Udyr - Wildman e Wraith of Echoes) mantêm scripts e testes
 * originais; este lote acrescenta as dezessete restantes.
 */
const LOT = [
  "Darius - Trifarian",
  "Raging Soul",
  "Kayn - Unleashed",
  "Miss Fortune - Captain",
  "Udyr - Wildman",
  "Wraith of Echoes",
  "Azir - Emperor of the Sands",
  "Sivir - Mercenary",
  "Lucian - Merciless",
  "Prepared Neophyte",
  "Revna the Lorekeeper",
  "Curtain Call",
  "Jhin - Virtuoso",
  "Wily Newtfish",
  "Shard of Undoing",
  "Frigid Jewel",
  "Hwei - Brooding Painter",
  "Jhin - Meticulous Killer",
  "Forgotten Library",
  "Star Spring",
  "Hungry Wolf",
  "Astral Heron",
  "Jayce - Brilliant Inventor",
  "Swain - Visionary",
];

describe("lot #349: registry and rules support", () => {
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
    const hwei = free("Hwei - Brooding Painter");
    const poro = free("Daring Poro");
    const defs = defsOf(hwei, poro);
    const run = () => {
      const game: Game = makeGame(
        {
          p1: {
            base: [hwei.id],
            hand: [poro.id],
            mainDeck: Array<string>(6).fill(poro.id),
          },
          p2: { hand: [poro.id], mainDeck: Array<string>(6).fill(poro.id) },
        },
        defs,
      );
      const [mine] = namedIn(game, "p1", "base", hwei.id);
      game.apply({
        type: "standardMove",
        seat: "p1",
        unitIds: [mine!],
        destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
      });
      driveWith(game, (decision) => {
        if (decision.kind === "chooseObjects") return [decision.options[0]!];
        if (decision.kind === "yesNo") return true;
        throw new Error(`Unexpected decision ${decision.kind}`);
      });
      resolveAll(game);
      const opponent = projectState(game.state, "p2");
      for (const handle of opponent.players.p1.hand) {
        expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
      }
      for (const real of game.state.players.p1.hand) {
        expect(opponent.cards[real]).toBeUndefined();
      }
      expect(namedIn(game, "p1", "mainDeck", poro.id)).toHaveLength(5);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
