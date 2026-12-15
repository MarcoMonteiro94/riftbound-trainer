import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, def } from "./helpers";

const sentry = free("Watchful Sentry");
const vengeance = free("Vengeance");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(sentry, vengeance, sergeant, def("Mind Rune"));
const providers = DEFAULT_RULES.effectProviders;

describe("Watchful Sentry: [Deathknell] — Draw 1.", () => {
  it("is registered with Deathknell", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Watchful Sentry")).toBe(true);
    const game = makeGame({ p1: { base: [sentry.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", sentry.id);
    expect(keywordsOf(game.state, game.defs, unit!, providers).map(({ id }) => id)).toContain(
      "deathknell",
    );
  });

  it("draws 1 when it dies", () => {
    const game = makeGame(
      {
        p1: { base: [sentry.id, sergeant.id], hand: [vengeance.id], mainDeck: [sergeant.id] },
        p2: { mainDeck: [sergeant.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", sentry.id);
    game.play(vengeance.id);
    game.decide([unit!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", sentry.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", sergeant.id)).toHaveLength(1);
  });

  it("does not trigger when another unit dies", () => {
    const game = makeGame(
      {
        p1: { base: [sentry.id, sergeant.id], hand: [vengeance.id], mainDeck: [sergeant.id] },
        p2: { mainDeck: [sergeant.id] },
      },
      defs,
    );
    const [other] = namedIn(game, "p1", "base", sergeant.id);
    game.play(vengeance.id);
    game.decide([other!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", sergeant.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "mainDeck", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", sentry.id)).toHaveLength(1);
  });
});
