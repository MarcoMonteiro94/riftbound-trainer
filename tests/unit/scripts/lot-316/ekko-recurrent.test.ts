import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const ekko = free("Ekko - Recurrent");
const vengeance = free("Vengeance");
const sergeant = free("Vanguard Sergeant");
const rune = def("Mind Rune");
const defs = defsOf(ekko, vengeance, sergeant, rune);
const providers = DEFAULT_RULES.effectProviders;

describe("Ekko - Recurrent: [Accelerate]. [Deathknell] — Recycle me to ready your runes.", () => {
  it("is registered with Accelerate and Deathknell", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Ekko - Recurrent")).toBe(true);
    const game = makeGame({ p1: { base: [ekko.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", ekko.id);
    expect(keywordsOf(game.state, game.defs, unit!, providers).map(({ id }) => id)).toEqual([
      "accelerate",
      "deathknell",
    ]);
  });

  it("recycles itself from the Trash and readies every friendly rune when it dies", () => {
    const game = makeGame(
      {
        p1: {
          base: [ekko.id],
          hand: [vengeance.id],
          exhaustedRunes: [rune.id, rune.id],
          mainDeck: [sergeant.id, sergeant.id],
        },
        p2: { mainDeck: [sergeant.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", ekko.id);
    const runes = namedIn(game, "p1", "base", rune.id);
    expect(runes.every((id) => game.state.cards[id]!.exhausted)).toBe(true);
    game.play(vengeance.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", ekko.id)).toHaveLength(0);
    void unit;
    expect(namedIn(game, "p1", "mainDeck", ekko.id)).toHaveLength(1);
    expect(runes.every((id) => game.state.cards[id]!.exhausted === false)).toBe(true);
  });

  it("does not fire when another unit dies", () => {
    const game = makeGame(
      {
        p1: {
          base: [ekko.id, sergeant.id],
          hand: [vengeance.id],
          exhaustedRunes: [rune.id],
          mainDeck: [sergeant.id],
        },
        p2: { mainDeck: [sergeant.id] },
      },
      defs,
    );
    const [other] = namedIn(game, "p1", "base", sergeant.id);
    const [exhaustedRune] = namedIn(game, "p1", "base", rune.id);
    game.play(vengeance.id);
    game.decide([other!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", ekko.id)).toHaveLength(1);
    expect(game.state.cards[exhaustedRune!]!.exhausted).toBe(true);
  });
});
