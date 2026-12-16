import { describe, expect, it } from "vitest";
import { keywordsOf, DEFAULT_RULES } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, mightOf, placeAt, withBuff } from "./helpers";

const sett = free("Sett - Kingpin");
const poro = free("Daring Poro");
const defs = defsOf(sett, poro);

describe("Sett - Kingpin: Tank and +1 Might per buffed friendly unit at my battlefield", () => {
  it("carries [Tank]", () => {
    expect(CARD_SCRIPTS["Sett - Kingpin"]!.keywords).toEqual([{ id: "tank" }]);
    const game = makeGame({ p1: { base: [sett.id] } }, defs);
    const [settId] = namedIn(game, "p1", "base", sett.id);
    expect(
      keywordsOf(game.state, game.defs, settId!, DEFAULT_RULES.effectProviders).map((k) => k.id),
    ).toContain("tank");
  });

  it("gets +1 Might for each buffed friendly unit at its battlefield, not enemy ones", () => {
    const game = makeGame(
      { p1: { base: [sett.id, poro.id, poro.id, poro.id] }, p2: { base: [poro.id] } },
      defs,
    );
    const [settId] = namedIn(game, "p1", "base", sett.id);
    const [first, second, plain] = namedIn(game, "p1", "base", poro.id);
    const enemy = namedIn(game, "p2", "base", poro.id)[0]!;
    placeAt(game, 0, "p1", [settId!, first!, second!, plain!, enemy]);
    withBuff(game, first!);
    withBuff(game, second!);
    withBuff(game, enemy);
    expect(mightOf(game, settId!)).toBe(7);
    withBuff(game, settId!);
    expect(mightOf(game, settId!)).toBe(9);
  });

  it("gets no bonus while in the Base", () => {
    const game = makeGame({ p1: { base: [sett.id, poro.id] } }, defs);
    const [settId] = namedIn(game, "p1", "base", sett.id);
    const [poroId] = namedIn(game, "p1", "base", poro.id);
    withBuff(game, poroId!);
    expect(mightOf(game, settId!)).toBe(5);
  });
});
