import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { defsOf, free, makeGame } from "./helpers";

/**
 * OGS+OGN+OPP/fury+chaos+body+order+calm+mind lote 1 (#337), with the engine
 * gaps (Bullet Time, Guerilla Warfare, Teemo - Swift Scout, Baited Hook and
 * Teemo - Strategist) closed by #467.
 */
const LOT = [
  "Lux - Crownguard",
  "Blind Fury",
  "Kadregrin the Infernal",
  "Sky Splitter",
  "Kai'Sa - Daughter of the Void",
  "Rhasa the Sunderer",
  "Soulgorger",
  "The Harrowing",
  "Dazzling Aurora",
  "Herald of Scales",
  "Overt Operation",
  "Albus Ferros",
  "Sett - Kingpin",
  "Spectral Matron",
  "Party Favors",
  "Ava Achiever",
  "Eager Apprentice",
  "Kai'Sa - Evolutionary",
  "Portal Rescue",
  "Undying Loyalty",
  "Bullet Time",
  "Guerilla Warfare",
  "Teemo - Swift Scout",
  "Baited Hook",
  "Teemo - Strategist",
];

describe("lot #337: registry and rules support", () => {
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

  it("replays deterministically and keeps hidden cards hidden", () => {
    const pakaa = free("Pakaa Cub");
    const poro = free("Daring Poro");
    const defs = defsOf(pakaa, poro);
    const run = () => {
      const game = makeGame(
        {
          p1: { hand: [pakaa.id], base: [poro.id], mainDeck: Array<string>(6).fill(poro.id) },
          p2: { hand: [poro.id], mainDeck: Array<string>(6).fill(poro.id) },
        },
        defs,
      );
      const card = game.state.players.p1.hand[0]!;
      game.edit((draft) => {
        draft.battlefields[0]!.controller = "p1";
        draft.runePools.p1.universal = 1;
      });
      game.apply({
        type: "hide",
        seat: "p1",
        cardId: card,
        battlefieldId: game.state.battlefields[0]!.card,
      });
      const opponent = projectState(game.state, "p2");
      const facedown = opponent.battlefields[0]!.facedown!;
      expect(opponent.cards[facedown]!.defId).toBe(HIDDEN_DEF_ID);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
