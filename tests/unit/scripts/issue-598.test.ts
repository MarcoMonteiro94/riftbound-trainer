import { describe, expect, it } from "vitest";
import { legalIntents } from "@/lib/sim/engine";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./lot-387/helpers";

const angleShot = free("Angle Shot");
const flurry = free("Flurry of Feathers");
const poro = free("Daring Poro");
const brutalizer = free("Brutalizer");
const defs = defsOf(angleShot, flurry, poro, brutalizer);

const playable = (game: ReturnType<typeof makeGame>, cardId: string) =>
  legalIntents(game.state, "p1", game.defs).some(
    (intent) => intent.type === "playCard" && intent.cardId === cardId,
  );

describe("#598: a modal spell with no viable mode is not playable", () => {
  it("Angle Shot with a unit and no Equipment is illegal, with an English message", () => {
    const game = makeGame({ p1: { hand: [angleShot.id], base: [poro.id] } }, defs);
    const [card] = namedIn(game, "p1", "hand", angleShot.id);
    expect(playable(game, card!)).toBe(false);
    const rejection = rejectionOf(() => game.play(angleShot.id));
    expect(rejection.code).toBe("no_legal_targets");
    expect(rejection.message).toMatch(/No legal mode/);
    expect(game.state.pendingDecision).toBeNull();
    expect(namedIn(game, "p1", "hand", angleShot.id)).toHaveLength(1);
  });

  it("Angle Shot with no units at all is illegal too", () => {
    const game = makeGame({ p1: { hand: [angleShot.id], base: [brutalizer.id] } }, defs);
    const [card] = namedIn(game, "p1", "hand", angleShot.id);
    expect(playable(game, card!)).toBe(false);
    expect(rejectionOf(() => game.play(angleShot.id)).code).toBe("no_legal_targets");
  });

  it("offers only the viable modes (Flurry of Feathers with no spell to counter)", () => {
    const game = makeGame({ p1: { hand: [flurry.id], mainDeck: [] } }, defs);
    const [card] = namedIn(game, "p1", "hand", flurry.id);
    expect(playable(game, card!)).toBe(true);
    game.play(flurry.id);
    // The Counter mode has no spell to target: the only mode is taken at once.
    expect(game.state.pendingDecision?.kind).not.toBe("chooseMode");
    resolveAll(game);
    expect(namedIn(game, "p1", "base", "token:Bird")).toHaveLength(4);
  });

  it("Angle Shot with an Equipment and a unit still offers the modes that work", () => {
    const game = makeGame(
      { p1: { hand: [angleShot.id], base: [poro.id, brutalizer.id], mainDeck: [poro.id] } },
      defs,
    );
    const [card] = namedIn(game, "p1", "hand", angleShot.id);
    expect(playable(game, card!)).toBe(true);
    game.play(angleShot.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseMode", seat: "p1" });
    // Whatever is offered always has a legal answer (the invariant of #598).
    const options =
      game.state.pendingDecision?.kind === "chooseMode" ? game.state.pendingDecision.options : [];
    expect(options.length).toBeGreaterThan(0);
    expect(
      legalIntents(game.state, "p1", game.defs).some((intent) => intent.type === "decide"),
    ).toBe(true);
  });
});
