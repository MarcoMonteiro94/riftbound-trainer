import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { botInput, botRng, heuristicBot } from "@/lib/sim/ai";
import { def, defsOf, makeGame, toBattlefield, toTrash } from "../scripts/lot-308/helpers";

const gust = def("Gust");
const morbidReturn = def("Morbid Return");
const poro = def("Daring Poro");
const chaosRune = def("Chaos Rune");
const defs = defsOf(gust, morbidReturn, poro, chaosRune);

type Game = ReturnType<typeof makeGame>;

function choose(game: Game) {
  const input = botInput(game.state, "p1", game.defs, {
    rng: botRng(1, "p1", game.state.seq),
  });
  return { input, intent: heuristicBot.choose(input) };
}

function spell(id: string, effect: CardDefinition["effect"]): CardDefinition {
  return {
    id,
    name: id,
    type: "spell",
    domains: ["chaos"],
    energyCost: 0,
    powerCost: [],
    tags: [],
    effect,
  };
}

describe("#826: the bot plays spells whose effect steps had value 0", () => {
  it("plays Gust to return an enemy unit at a battlefield to its owner's hand", () => {
    const game = makeGame(
      {
        p1: { hand: [gust.id], runes: [chaosRune.id] },
        p2: { base: [poro.id], mainDeck: [poro.id, poro.id, poro.id] },
      },
      defs,
    );
    const poroId = game.state.players.p2.base[0]!;
    toBattlefield(game, poroId, 0);
    const gustId = game.state.players.p1.hand[0]!;
    const { input, intent } = choose(game);
    expect(
      input.legal.some((candidate) => candidate.type === "playCard" && candidate.cardId === gustId),
    ).toBe(true);
    expect(intent).toMatchObject({ type: "playCard", cardId: gustId });

    game.apply(intent);
    for (let guard = 0; guard < 10 && game.state.pendingDecision !== null; guard++) {
      const decision = choose(game).intent;
      if (decision.type !== "decide") break;
      game.apply(decision);
    }
    expect(game.state.pendingDecision).toBeNull();
  });

  it("plays Morbid Return with a friendly unit in the trash", () => {
    const game = makeGame(
      {
        p1: {
          hand: [morbidReturn.id],
          base: [poro.id],
          runes: [chaosRune.id, chaosRune.id],
        },
        p2: { mainDeck: [poro.id, poro.id, poro.id] },
      },
      defs,
    );
    const poroId = game.state.players.p1.base[0]!;
    toTrash(game, poroId, "p1");
    const spellId = game.state.players.p1.hand[0]!;
    const { intent } = choose(game);
    expect(intent).toMatchObject({ type: "playCard", cardId: spellId });
  });

  it.each([
    ["kill", spell("spell-kill", { kind: "kill", target: { type: "unit", controller: "enemy" } })],
    [
      "banish",
      spell("spell-banish", {
        kind: "banish",
        target: { type: "unit", controller: "enemy" },
      }),
    ],
    [
      "ready",
      spell("spell-ready", { kind: "ready", target: { type: "unit", controller: "friendly" } }),
    ],
    ["add", spell("spell-add", { kind: "add", energy: 1 })],
    [
      "chooseMode",
      spell("spell-mode", { kind: "chooseMode", count: 1, modes: [{ kind: "draw", amount: 1 }] }),
    ],
    [
      "createDelayed",
      spell("spell-delayed", {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn" },
          ability: {
            id: "delayed-draw",
            kind: "triggered",
            trigger: { event: "cardPlayed" },
            effect: { kind: "draw", amount: 1 },
          },
        },
      }),
    ],
    ["eachPlayer", spell("spell-each", { kind: "eachPlayer", step: { kind: "draw", amount: 1 } })],
  ])("scores %s as playable instead of -1", (_label, card) => {
    const game = makeGame(
      {
        p1: {
          hand: [card.id],
          base: [poro.id],
          mainDeck: [poro.id, poro.id, poro.id],
        },
        p2: {
          base: [poro.id],
          mainDeck: [poro.id, poro.id, poro.id],
        },
      },
      { ...defs, [card.id]: card },
    );
    const cardId = game.state.players.p1.hand[0]!;
    const friendly = game.state.players.p1.base[0]!;
    game.edit((draft) => {
      draft.cards[friendly]!.exhausted = true;
    });
    const { input, intent } = choose(game);
    expect(
      input.legal.some((candidate) => candidate.type === "playCard" && candidate.cardId === cardId),
    ).toBe(true);
    expect(intent).toMatchObject({ type: "playCard", cardId });
  });
});
