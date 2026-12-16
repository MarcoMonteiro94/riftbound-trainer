import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  defsOf,
  field,
  free,
  makeGame,
  mightOf,
  namedIn,
  placeAt,
  resolveAll,
  setPool,
  settle,
  type Game,
} from "./helpers";

const kennen = free("Kennen - Keeper of Balance");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(kennen, sergeant, gust);

describe("Kennen - Keeper of Balance: [Hidden] pay [2] to Stun; +2 Might with a stunned enemy here.", () => {
  it("is registered with Hidden, both optional Stun triggers and the Might passive", () => {
    expect(CARD_SCRIPTS["Kennen - Keeper of Balance"]!.keywords).toEqual([{ id: "hidden" }]);
    expect(CARD_SCRIPTS["Kennen - Keeper of Balance"]!.abilities).toMatchObject([
      {
        kind: "triggered",
        trigger: { event: "cardPlayed", filter: { self: true } },
        optional: true,
        cost: { energy: 2 },
      },
      {
        kind: "triggered",
        trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
        optional: true,
        cost: { energy: 2 },
      },
      { kind: "passive" },
    ]);
  });

  function playKennen(pay: boolean): Game {
    const game = makeGame(
      {
        p1: { hand: [kennen.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    setPool(game, 2);
    game.play(kennen.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    game.decide(pay);
    if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([enemy!]);
    resolveAll(game);
    return game;
  }

  it("when played, paying [2] stuns a chosen unit; declining keeps the Energy", () => {
    const paid = playKennen(true);
    expect(namedIn(paid, "p2", "base", sergeant.id)).toHaveLength(1);
    const [stunned] = namedIn(paid, "p2", "base", sergeant.id);
    expect(paid.state.cards[stunned!]!.stunned).toBe(true);
    expect(paid.state.runePools.p1.energy).toBe(0);

    const declined = playKennen(false);
    const [kept] = namedIn(declined, "p2", "base", sergeant.id);
    expect(declined.state.cards[kept!]!.stunned).not.toBe(true);
    expect(declined.state.runePools.p1.energy).toBe(2);
  });

  it("when attacking, paying [2] stuns a chosen unit", () => {
    const game = makeGame({ p1: { base: [kennen.id] }, p2: { base: [sergeant.id] } }, defs);
    const [attacker] = namedIn(game, "p1", "base", kennen.id);
    const [defender] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [defender!]);
    setPool(game, 2);
    attack(game, [attacker!]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    game.decide(true);
    if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([defender!]);
    resolveAll(game);
    expect(game.state.cards[defender!]!.stunned).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("has +2 Might while a stunned enemy unit is here, and not otherwise", () => {
    const game = makeGame({ p1: { base: [kennen.id] }, p2: { base: [sergeant.id] } }, defs);
    const [self] = namedIn(game, "p1", "base", kennen.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p1", [self!]);
    placeAt(game, 0, "p2", [enemy!]);
    expect(mightOf(game, self!)).toBe(2);
    game.edit((draft) => {
      draft.cards[enemy!]!.stunned = true;
    });
    expect(mightOf(game, self!)).toBe(4);
    expect(field(game, 0).units).toEqual(expect.arrayContaining([self, enemy]));
  });
});
