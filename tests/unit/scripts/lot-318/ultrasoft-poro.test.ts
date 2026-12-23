import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hashState, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const card = free("Ultrasoft Poro");
const defs = defsOf(card);
const providers = DEFAULT_RULES.effectProviders;

function activate(game: Game, poro: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: poro,
    abilityId: "playBirds",
  });
}

/** Settles the chain, sending each token a Location is asked for (#1389) to the Base. */
function tokensToBase(game: Parameters<typeof resolveAll>[0]) {
  for (let guard = 0; guard < 20; guard += 1) {
    if (game.state.pendingDecision?.kind === "chooseLocation") game.decide("base");
    else if (game.state.chain.items.length > 0) game.passBoth();
    else break;
  }
  resolveAll(game);
}

describe("Ultrasoft Poro: [E]: Play two 1 Might Bird unit tokens with [Deflect]. Only while at a battlefield.", () => {
  it("is registered with the activated ability, condition and tokens", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Ultrasoft Poro")).toBe(true);
    expect(CARD_SCRIPTS["Ultrasoft Poro"]!.abilities[0]).toMatchObject({
      kind: "activated",
      cost: { exhaustSelf: true },
      condition: { kind: "source", filter: { location: "battlefield" } },
      effect: { kind: "playToken", token: "Bird", count: 2, keywords: [{ id: "deflect" }] },
    });
  });

  it("exhausts to play two exhausted 1 Might Bird tokens with [Deflect] at a battlefield", () => {
    const game = makeGame({ p1: { base: [card.id] } }, defs);
    const [poro] = namedIn(game, "p1", "base", card.id);
    placeAt(game, 0, "p1", [poro!]);
    activate(game, poro!);
    tokensToBase(game);
    expect(game.state.cards[poro!]!.exhausted).toBe(true);
    const tokens = namedIn(game, "p1", "base", "token:Bird");
    expect(tokens).toHaveLength(2);
    for (const token of tokens) {
      expect(game.state.cards[token]).toMatchObject({ token: true, exhausted: true });
      expect(getMight(game.state, game.defs, token, providers)).toBe(1);
      expect(keywordsOf(game.state, game.defs, token, providers)).toContainEqual({
        id: "deflect",
        value: 1,
      });
    }
  });

  it("cannot be used while it is not at a battlefield", () => {
    const game = makeGame({ p1: { base: [card.id] } }, defs);
    const [poro] = namedIn(game, "p1", "base", card.id);
    expect(rejectionOf(() => activate(game, poro!)).code).toBe("condition_not_met");
    expect(namedIn(game, "p1", "base", "token:Bird")).toHaveLength(0);
  });

  it("cannot be used again while exhausted", () => {
    const game = makeGame({ p1: { base: [card.id] } }, defs);
    const [poro] = namedIn(game, "p1", "base", card.id);
    placeAt(game, 0, "p1", [poro!]);
    activate(game, poro!);
    tokensToBase(game);
    expect(rejectionOf(() => activate(game, poro!)).code).toBe("card_exhausted");
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = makeGame({ p1: { base: [card.id] } }, defs);
      const [poro] = namedIn(game, "p1", "base", card.id);
      placeAt(game, 0, "p1", [poro!]);
      activate(game, poro!);
      tokensToBase(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
