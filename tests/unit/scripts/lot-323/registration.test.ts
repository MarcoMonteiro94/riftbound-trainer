import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

/** SFD/order+calm+mind lot 4 (#323). */
const LOT = [
  "Hostile Takeover",
  "Brutalizer",
  "Disarming Rake",
  "Emperor's Divide",
  "Feral Strength",
  "Guardian Angel",
  "Guardian of the Passage",
  "Heart of Dark Ice",
  "Irelia - Fervent",
  "Janna - Savior",
  "Poro Snax",
  "Ribbon Dancer",
  "Royal Entourage",
  "Simian Ancestor",
  "Sterak's Gage",
];

/** Cards blocked by engine gaps (issue #403). */
const EXCLUDED = ["Aphelios - Exalted", "Thwonk!"];

describe("SFD/order+calm+mind lot 4 (#323): registry and rules support", () => {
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

  it("leaves the cards blocked by engine gaps out until #403 is done", () => {
    for (const name of EXCLUDED) {
      expect(hasRulesScript(name), name).toBe(false);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(false);
    }
  });

  it("replays a lot scenario deterministically and keeps hidden hands hidden", () => {
    const feral = free("Feral Strength");
    const gust = free("Gust");
    const sergeant = free("Vanguard Sergeant");
    const defs = defsOf(feral, gust, sergeant);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [feral.id, gust.id, gust.id],
            base: [sergeant.id],
            mainDeck: Array<string>(6).fill(gust.id),
          },
          p2: { hand: [gust.id], base: [sergeant.id], mainDeck: Array<string>(6).fill(gust.id) },
        },
        defs,
      );
      const [target] = namedIn(game, "p1", "base", sergeant.id);
      game.play(feral.id);
      if (game.state.pendingDecision !== null) game.decide([target!]);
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
