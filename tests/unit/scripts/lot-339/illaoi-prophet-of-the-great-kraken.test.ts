import { describe, expect, it } from "vitest";
import type { CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  conquerWith,
  def,
  defsOf,
  free,
  makeGame,
  mightOf,
  namedIn,
  resolveAll,
  setPool,
} from "./helpers";

const illaoi = def("Illaoi - Prophet of the Great Kraken");
const poro = free("Daring Poro");
const defs = defsOf(illaoi, poro);

/** Settles the chain, sending each token a Location is asked for (#1389) to the Base. */
function tokensToBase(game: Parameters<typeof resolveAll>[0]) {
  for (let guard = 0; guard < 20; guard += 1) {
    if (game.state.pendingDecision?.kind === "chooseLocation") game.decide("base");
    else if (game.state.chain.items.length > 0) game.passBoth();
    else break;
  }
  resolveAll(game);
}

describe("Illaoi - Prophet of the Great Kraken: play a Tentacle on play or score; +1 Might per token unit you control.", () => {
  it("is registered with the play and score Tentacle triggers and the token Might passive", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Illaoi - Prophet of the Great Kraken")).toBe(true);
    expect(CARD_SCRIPTS["Illaoi - Prophet of the Great Kraken"]!.abilities).toMatchObject([
      { kind: "triggered", trigger: { event: "cardPlayed", filter: { self: true } } },
      { kind: "triggered", trigger: { event: "scored", filter: { self: true } } },
      { kind: "passive", effects: [{ op: { kind: "modifyMight" } }] },
    ]);
  });

  it("plays a Tentacle on play and gains +1 Might per token unit you control", () => {
    const game = makeGame(
      {
        p1: { hand: [illaoi.id], base: [poro.id] },
        p2: { base: [poro.id] },
      },
      defs,
    );
    setPool(game, 6);
    game.play(illaoi.id);
    resolveAll(game);
    const [illaoiId] = namedIn(game, "p1", "base", illaoi.id) as [CardInstanceId];
    expect(namedIn(game, "p1", "base", "token:Tentacle")).toHaveLength(1);
    // Printed 4 + 1 Tentacle token; non-token units (friendly or enemy) do not count.
    expect(mightOf(game, illaoiId)).toBe(5);
  });

  it("plays another Tentacle when it scores", () => {
    const game = makeGame(
      {
        p1: { hand: [illaoi.id] },
        p2: { mainDeck: Array<string>(4).fill(poro.id) },
      },
      defs,
    );
    setPool(game, 6);
    game.play(illaoi.id);
    resolveAll(game);
    const [illaoiId] = namedIn(game, "p1", "base", illaoi.id) as [CardInstanceId];
    game.edit((draft) => void (draft.cards[illaoiId]!.exhausted = false));
    conquerWith(game, [illaoiId]);
    tokensToBase(game);
    expect(namedIn(game, "p1", "base", "token:Tentacle")).toHaveLength(2);
    expect(mightOf(game, illaoiId)).toBe(6);
  });
});
