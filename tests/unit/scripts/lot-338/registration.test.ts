import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

/**
 * OPP+SFD+UNL/fury+chaos+body+order+calm+mind+colorless lote 1 (#338).
 * Jaull-Fish, Needlessly Large Yordle, Card Sharp, Hextech Anomaly and
 * Dancing Grenade ficaram de fora pelas lacunas de engine da issue #479 e
 * foram adicionadas com os scripts novos.
 */
const LOT = [
  "Ornn - Fire Below the Mountain",
  "Jayce - Man of Progress",
  "Against the Odds",
  "Battering Ram",
  "Rell - Magnetic",
  "Fizz - Trickster",
  "Arcane Shift",
  "Ancient Henge",
  "Show of Strength",
  "Glasc Mixologist",
  "Arise!",
  "Ornn - Forge God",
  "Pickpocket",
  "Seat of Power",
  "Right of Conquest",
  "Thrill of the Hunt",
  "Hextech Gauntlets",
  "Bone Skewer",
  "Cursed Sarcophagus",
  "Diana - Scorn of the Moon",
  "Jaull-Fish",
  "Needlessly Large Yordle",
  "Card Sharp",
  "Hextech Anomaly",
  "Dancing Grenade",
];

describe("lot #338: registry and rules support", () => {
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
    const spell = free("Right of Conquest");
    const poro = free("Daring Poro");
    const defs = defsOf(spell, poro);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [spell.id, poro.id],
            mainDeck: Array<string>(6).fill(poro.id),
          },
          p2: { hand: [poro.id], mainDeck: Array<string>(6).fill(poro.id) },
        },
        defs,
      );
      game.play(spell.id);
      resolveAll(game);
      const opponent = projectState(game.state, "p2");
      expect(opponent.players.p1.hand.length).toBeGreaterThan(0);
      for (const handle of opponent.players.p1.hand) {
        expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
      }
      expect(namedIn(game, "p1", "hand", poro.id).length).toBeGreaterThan(0);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
