import { describe, expect, it } from "vitest";
import {
  attack,
  answer,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  setPool,
} from "./helpers";

const ava = free("Ava Achiever");
const pakaa = def("Pakaa Cub");
const poro = free("Daring Poro");
const defs = defsOf(ava, pakaa, poro);

function stage(mind: number, hand: string[] = [pakaa.id]) {
  const game = makeGame({ p1: { base: [ava.id], hand }, p2: { base: [poro.id] } }, defs);
  const [avaId] = namedIn(game, "p1", "base", ava.id);
  placeAt(game, 0, "p2", [namedIn(game, "p2", "base", poro.id)[0]!]);
  setPool(game, 0, { mind });
  attack(game, [avaId!], 0);
  return { game, avaId: avaId! };
}

describe("Ava Achiever: when I attack, may pay [mind] to play a Hidden card from hand here ignoring its cost", () => {
  it("pays [mind] and plays the Hidden card to the attacked battlefield ignoring its cost", () => {
    const { game } = stage(1);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    answer(game, true);
    while (game.state.pendingDecision !== null) {
      if (game.state.pendingDecision.kind === "yesNo") game.decide(true);
      else if (game.state.pendingDecision.kind === "chooseObjects") {
        if (game.state.pendingDecision.options.length === 0) game.decide([]);
        else game.decide([game.state.pendingDecision.options[0]!]);
      } else throw new Error(`Unexpected decision ${game.state.pendingDecision.kind}`);
    }
    while (game.state.chain.items.length > 0) game.passBoth();
    expect(game.state.runePools.p1.power.mind ?? 0).toBe(0);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(
      game.state.battlefields[0]!.units.some(
        (id) =>
          game.state.cards[id]?.defId === pakaa.id && game.state.cards[id]?.controller === "p1",
      ),
    ).toBe(true);
    expect(namedIn(game, "p1", "hand", pakaa.id)).toHaveLength(0);
  });

  it("declining keeps the mind Power and the card in hand", () => {
    const { game } = stage(1);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    answer(game, false);
    resolveAll(game);
    expect(game.state.runePools.p1.power.mind).toBe(1);
    expect(namedIn(game, "p1", "hand", pakaa.id)).toHaveLength(1);
  });

  it("does not offer the play with no Hidden card in hand", () => {
    const { game } = stage(1, [poro.id]);
    if (game.state.pendingDecision?.kind === "yesNo") answer(game, false);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(1);
  });
});
