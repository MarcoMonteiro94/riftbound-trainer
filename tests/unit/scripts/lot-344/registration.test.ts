import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { defsOf, free, hideCard, makeGame, namedIn } from "./helpers";

/**
 * OGN+OPP+SFD+UNL+VEN/fury+chaos+body+order+calm+mind/colorless lote 2 (#344).
 *
 * Fora do lote por lacuna de engine (#494): Affectionate Poro ("if I haven't
 * been dealt damage this turn" não é expressável: não há contador de dano
 * recebido por unidade no turno e o Combat Cleanup cura antes do combatEnded).
 */
const LOT = [
  "Tryndamere - Barbarian",
  "Ember Monk",
  "Draven - Glorious Executioner",
  "Ezreal - Prodigal Explorer",
  "Fiora - Grand Duelist",
  "Draven - Vanquisher",
  "Void Drone",
  "Black Market Broker",
  "Corrupt Enforcer",
  "Edge of Night",
  "Sivir - Ambitious",
  "Altar of Memories",
  "Drag Under",
  "Fiora - Worthy",
  "Katarina - Reckless",
  "Yeti Brawler",
  "Vi - Piltover Enforcer",
  "Evelynn - Entrancing",
  "Kha'Zix - Voidreaver",
  "Grim Resolve",
  "Nidalee - Cat Form",
  "Back Off",
  "Trapping Grounds",
  "Tornado Warrior",
  "Kennen - Heart of the Tempest",
  "Decree of Focus",
  "Mournful Witness",
];

describe("lot #344: registry and rules support", () => {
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

  it("leaves Affectionate Poro out until the engine tracks damage received this turn", () => {
    const card = findCatalogCard("Affectionate Poro")!;
    expect(hasRulesScript("Affectionate Poro")).toBe(false);
    expect(cardRulesSupport(card)).toBe(false);
  });

  it("replays deterministically and keeps hidden cards hidden", () => {
    const edge = free("Edge of Night");
    const poro = free("Daring Poro");
    const defs = defsOf(edge, poro);
    const run = () => {
      const game = makeGame(
        {
          p1: { hand: [edge.id, poro.id], mainDeck: Array<string>(6).fill(poro.id) },
          p2: { hand: [poro.id], mainDeck: Array<string>(6).fill(poro.id) },
        },
        defs,
      );
      const handCard = game.state.players.p1.hand[0]!;
      hideCard(game, "p1", handCard);
      const opponent = projectState(game.state, "p2");
      const facedown = opponent.battlefields[0]!.facedown!;
      expect(opponent.cards[facedown]!.defId).toBe(HIDDEN_DEF_ID);
      expect(opponent.cards[game.state.battlefields[0]!.facedown!]).toBeUndefined();
      expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(1);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
