import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  attack,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const azir = free("Azir - Sovereign");
const surge = free("Production Surge");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const orderRune = free("Order Rune");
const defs = defsOf(azir, surge, sergeant, gust, orderRune);

function tokensOf(game: Game) {
  return namedIn(game, "p1", "base", "token:Mech");
}

function stagedAttack() {
  const game = makeGame(
    {
      p1: {
        base: [azir.id, sergeant.id],
        hand: [surge.id, surge.id],
        mainDeck: Array<string>(8).fill(gust.id),
      },
      p2: { base: [sergeant.id], mainDeck: Array<string>(8).fill(gust.id) },
    },
    defs,
  );
  game.play(surge.id);
  resolveAll(game);
  game.play(surge.id);
  resolveAll(game);
  const tokens = tokensOf(game);
  expect(tokens).toHaveLength(2);
  const [attacker] = namedIn(game, "p1", "base", azir.id);
  const [none] = namedIn(game, "p1", "base", sergeant.id);
  const [defender] = namedIn(game, "p2", "base", sergeant.id);
  placeAt(game, 0, "p2", [defender!]);
  attack(game, [attacker!]);
  return { game, attacker: attacker!, tokens, none: none! };
}

describe("Azir - Sovereign: [Accelerate]. When I attack, you may move any number of your token units to this battlefield.", () => {
  it("is registered with Accelerate and the optional attack trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Azir - Sovereign")).toBe(true);
    expect(CARD_SCRIPTS["Azir - Sovereign"]!.keywords).toEqual([{ id: "accelerate" }]);
    expect(CARD_SCRIPTS["Azir - Sovereign"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      optional: true,
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly", token: true },
            count: "anyNumber",
          },
          { kind: "move", to: "here" },
        ],
      },
    });
  });

  it("enters ready only when Accelerate is paid", () => {
    const run = (pay: boolean) => {
      const game = makeGame(
        { p1: { hand: [azir.id], runes: Array<string>(2).fill(orderRune.id) } },
        defs,
      );
      game.play(azir.id);
      expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
      answer(game, pay);
      const [unit] = namedIn(game, "p1", "base", azir.id);
      return game.state.cards[unit!]!.exhausted;
    };
    expect(run(false)).toBe(true);
    expect(run(true)).toBe(false);
  });

  it("moves any number of your token units to this battlefield", () => {
    const { game, attacker, tokens, none } = stagedAttack();
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    game.decide(true);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    const options = game.state.pendingDecision!.options as string[];
    expect(options).toEqual(expect.arrayContaining(tokens));
    expect(options).not.toContain(none);
    expect(options).not.toContain(attacker);
    game.decide([tokens[0]!]);
    resolveAll(game);
    const battlefield = game.state.battlefields[0]!;
    expect(battlefield.units).toContain(attacker);
    expect(battlefield.units).toContain(tokens[0]);
    expect(battlefield.units).not.toContain(tokens[1]);
    expect(game.state.players.p1.base).toContain(tokens[1]);
  });

  it("declined, moves no token units", () => {
    const { game, tokens } = stagedAttack();
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    game.decide(false);
    resolveAll(game);
    const battlefield = game.state.battlefields[0]!;
    for (const token of tokens) {
      expect(battlefield.units).not.toContain(token);
      expect(game.state.players.p1.base).toContain(token);
    }
  });
});
