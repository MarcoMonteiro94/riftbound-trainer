import { describe, expect, it } from "vitest";
import { findCatalogCard, hasRulesScript, cardRulesSupport } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { defsOf, free, makeGame, namedIn, resolveAll, settle } from "../lot-317/helpers";

/** Painel SFD/fury+chaos+mind lote 1 (#320). */
const LOT = [
  "Beast Below",
  "Boots of Swiftness",
  "Cull",
  "Danger Zone",
  "Downwell",
  "Factory Recall",
  "Fae Porter",
  "Jae Medarda",
  "Last Rites",
  "Loyal Pup",
  "Master Bingwen",
  "Overzealous Fan",
  "Spinning Axe",
  "Spirit Wheel",
  "Windsinger",
];

/** Cartas dependentes de lacunas de engine abertas em #393. */
const EXCLUDED = ["Irelia - Graceful", "Switcheroo"];

describe("SFD lot 1 (#320): registry and rules support", () => {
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

  it("leaves the cards blocked by engine gaps out until #393 is done", () => {
    for (const name of EXCLUDED) {
      expect(hasRulesScript(name), name).toBe(false);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(false);
    }
  });

  it("replays a lot scenario deterministically and keeps hidden cards hidden", () => {
    const axe = free("Spinning Axe");
    const zone = free("Danger Zone");
    const mech = free("Mega-Mech");
    const sergeant = free("Vanguard Sergeant");
    const gust = free("Gust");
    const defs = defsOf(axe, zone, mech, sergeant, gust);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [axe.id, zone.id, gust.id],
            base: [mech.id, sergeant.id],
            mainDeck: Array<string>(6).fill(gust.id),
          },
          p2: { hand: [gust.id], base: [sergeant.id], mainDeck: Array<string>(6).fill(gust.id) },
        },
        defs,
      );
      const [attackTarget] = namedIn(game, "p1", "base", sergeant.id);
      game.play(axe.id);
      settle(game);
      if (game.state.pendingDecision !== null) game.decide([attackTarget!]);
      resolveAll(game);
      game.play(zone.id);
      settle(game);
      if (game.state.pendingDecision?.kind === "yesNo") game.decide(false);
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
