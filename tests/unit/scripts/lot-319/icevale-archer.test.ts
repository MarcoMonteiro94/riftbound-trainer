import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  rune,
  settle,
  type Game,
} from "./helpers";

const archer = free("Icevale Archer");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(archer, sergeant, gust, rune);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function combat(runes = 1) {
  const game = makeGame(
    {
      p1: { base: [archer.id], runes: Array<string>(runes).fill(rune.id) },
      p2: { base: [sergeant.id], mainDeck: Array<string>(6).fill(gust.id) },
    },
    defs,
  );
  const [attacker] = namedIn(game, "p1", "base", archer.id);
  const [defender] = namedIn(game, "p2", "base", sergeant.id);
  placeAt(game, 0, "p2", [defender!]);
  attack(game, [attacker!]);
  return { game, attacker: attacker!, defender: defender! };
}

describe("Icevale Archer: When I attack, you may pay 1 to give a unit here -1 Might this turn.", () => {
  it("is registered with the optional attack trigger and energy cost", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Icevale Archer")).toBe(true);
    expect(CARD_SCRIPTS["Icevale Archer"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      optional: true,
      cost: { energy: 1 },
    });
  });

  it("paid, gives a chosen unit here -1 Might this turn", () => {
    const { game, defender } = combat();
    const before = mightOf(game, defender);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    const [runeId] = namedIn(game, "p1", "base", rune.id);
    game.decide(true, { payWith: [{ runeId: runeId!, ability: "exhaust" }] });
    if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([defender]);
    resolveAll(game);
    expect(mightOf(game, defender)).toBe(before - 1);
    expect(game.state.cards[runeId!]!.exhausted).toBe(true);
  });

  it("can target a friendly unit here", () => {
    const { game, attacker } = combat();
    const before = mightOf(game, attacker);
    settle(game);
    const [runeId] = namedIn(game, "p1", "base", rune.id);
    game.decide(true, { payWith: [{ runeId: runeId!, ability: "exhaust" }] });
    if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([attacker]);
    resolveAll(game);
    expect(mightOf(game, attacker)).toBe(before - 1);
  });

  it("declined, the Might does not change and the rune is not spent", () => {
    const { game, defender } = combat();
    const before = mightOf(game, defender);
    settle(game);
    game.decide(false);
    resolveAll(game);
    expect(mightOf(game, defender)).toBe(before);
    const [runeId] = namedIn(game, "p1", "base", rune.id);
    expect(game.state.cards[runeId!]!.exhausted).toBe(false);
  });

  it("without Energy, only declining is offered", () => {
    const { game, defender } = combat(0);
    const before = mightOf(game, defender);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "yesNo",
      seat: "p1",
      options: [false],
    });
    game.decide(false);
    resolveAll(game);
    expect(mightOf(game, defender)).toBe(before);
  });

  it("does not trigger when it defends", () => {
    const game = makeGame({ p1: { base: [sergeant.id] }, p2: { base: [archer.id] } }, defs);
    const [attacker] = namedIn(game, "p1", "base", sergeant.id);
    const [defender] = namedIn(game, "p2", "base", archer.id);
    placeAt(game, 0, "p2", [defender!]);
    attack(game, [attacker!]);
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
  });
});
