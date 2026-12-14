import { describe, expect, it } from "vitest";
import { createGame, DEFAULT_RULES, type GameConfigInput } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { cardIdOf } from "@/lib/sim/cards/to-card-definition";
import { STARTER_DECKS } from "@/lib/sim/cards/decks/starters";
import { starterDefinitions, starterMatchSetup, starterScripts } from "@/lib/sim/cards";

const names = STARTER_DECKS.flatMap((deck) => [
  deck.legend,
  deck.champion,
  ...deck.mainDeck.map((entry) => entry.name),
  ...deck.runes.map((entry) => entry.name),
  ...deck.battlefields,
]);

describe("starter match setup (#106)", () => {
  it("defines every distinct card of both decks, with its script applied", () => {
    const defs = starterDefinitions();
    for (const name of new Set(names)) {
      const def = defs[cardIdOf(name)];
      expect(def, name).toBeDefined();
      if (Object.hasOwn(CARD_SCRIPTS, name)) {
        const script = CARD_SCRIPTS[name]!;
        if (script.abilities.length) expect(def!.abilities, name).toEqual(script.abilities);
        if (script.effect) expect(def!.effect, name).toEqual(script.effect);
        if (script.keywords)
          expect(def!.keywords, name).toEqual(expect.arrayContaining(script.keywords));
      }
    }
  });

  it("returns the scripts of the starter cards, and Vanguard Sergeant has none on purpose", () => {
    const scripts = starterScripts();
    const unscripted = [...new Set(names)].filter((name) => !Object.hasOwn(scripts, name));
    // Vanguard Sergeant has no rules text: it plays as a vanilla unit (#100).
    expect(unscripted).toEqual(["Vanguard Sergeant"]);
    for (const [name, script] of Object.entries(scripts)) {
      expect(script, name).toBe(CARD_SCRIPTS[name]);
    }
  });

  it("builds a config that createGame accepts, for any seed", () => {
    for (const seed of [1, 99]) {
      const { config, defs, rules } = starterMatchSetup(seed);
      expect(rules).toBe(DEFAULT_RULES);
      const input: GameConfigInput = config;
      expect(input.seed).toBe(seed);
      const state = createGame(input, defs, rules);
      expect(state.status.kind).toBe("setup");
      expect(state.turn.phase).toBe("mulligan");
    }
  });
});
