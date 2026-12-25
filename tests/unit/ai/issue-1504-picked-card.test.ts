/**
 * #1504: a carta própria que o efeito traz (para a mão ou para o jogo) é um ganho. Antes a
 * heurística dava nota negativa a ela: recusava a escolha opcional e, na obrigatória, pegava a
 * pior. Um caso por formato de efeito.
 */

import { describe, expect, it } from "vitest";
import {
  botInput,
  botRng,
  createHeuristicBot,
  DEFAULT_HEURISTIC_WEIGHTS,
  heuristicBot,
  type Bot,
} from "@/lib/sim/ai";
import { LEVEL_NOISE } from "@/lib/sim/ai/levels";
import type {
  CardDefinition,
  CardInstanceId,
  IntentInput,
  PendingDecision,
} from "@/lib/sim/engine";
import {
  becomeField,
  conquerWith,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  toTrash,
  type Game,
} from "../scripts/errata/helpers";
import { hideCard } from "../scripts/lot-344/helpers";

const poro = free("Daring Poro");
/** A melhor que dá para pagar logo. */
const good: CardDefinition = { ...poro, id: "good", name: "Good", energyCost: 2, might: 3 };
const weak: CardDefinition = { ...poro, id: "weak", name: "Weak", energyCost: 1, might: 1 };
/** Cara demais para os próximos turnos. */
const pricey: CardDefinition = { ...poro, id: "pricey", name: "Pricey", energyCost: 9, might: 9 };
const big: CardDefinition = { ...poro, id: "big", name: "Big", might: 6 };
const small: CardDefinition = { ...poro, id: "small", name: "Small", might: 1 };

const noisy = createHeuristicBot(DEFAULT_HEURISTIC_WEIGHTS, { noise: LEVEL_NOISE.facil });

function botIntent(game: Game, bot: Bot = heuristicBot, seed = 1): IntentInput {
  const seat = game.state.pendingDecision!.seat;
  return bot.choose(
    botInput(game.state, seat, game.defs, { rng: botRng(seed, seat, game.state.seq) }),
  );
}

/** Avança até a decisão que `wanted` reconhece; o resto é respondido com a primeira opção. */
function until(game: Game, wanted: (decision: PendingDecision) => boolean): PendingDecision {
  for (let guard = 0; guard < 60; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision === null) {
      game.passBoth();
      continue;
    }
    if (wanted(decision)) return decision;
    if (decision.kind === "yesNo") game.decide(decision.options.includes(true));
    else if (decision.kind === "orderItems") game.decide([...(decision.options as string[])]);
    else game.decide([decision.options[0] as string]);
  }
  throw new Error("The expected decision was not asked");
}

const names = (game: Game, ids: readonly string[]) =>
  ids.map((id) => game.defs[game.state.cards[id as CardInstanceId]!.defId]!.name);

function picked(game: Game, bot?: Bot, seed?: number): string[] {
  const intent = botIntent(game, bot, seed);
  expect(intent.type).toBe("decide");
  return names(game, (intent as unknown as { answer: string[] }).answer);
}

/** A escolha de cartas entre as de `zone` do p1. */
function choiceAmong(game: Game, zone: "mainDeck" | "trash") {
  return until(
    game,
    (decision) =>
      decision.kind === "chooseObjects" &&
      (game.state.players.p1[zone] as readonly string[]).includes(decision.options[0] as string),
  );
}

describe("heuristic bot: look at the top cards, may draw one (Lightning Rush)", () => {
  const rush = free("Lightning Rush");
  const play = (deck: CardDefinition[]) => {
    const game = makeGame(
      { p1: { hand: [rush.id], mainDeck: deck.map((card) => card.id) }, p2: {} },
      defsOf(rush, good, weak, pricey),
    );
    game.play(rush.id);
    choiceAmong(game, "mainDeck");
    return game;
  };

  it("draws the best card it can pay soon", () => {
    expect(picked(play([weak, pricey, good]))).toEqual(["Good"]);
  });

  it("still draws one when none can be paid soon", () => {
    expect(picked(play([pricey, pricey, pricey]))).toEqual(["Pricey"]);
  });

  it("never turns the card down at Easy's noise", () => {
    const game = play([weak, pricey, good]);
    for (let seed = 1; seed <= 25; seed += 1) {
      expect(picked(game, noisy, seed), `seed ${seed}`).toHaveLength(1);
    }
  });
});

describe("heuristic bot: look at the top cards, draw exactly one (Stacked Deck)", () => {
  it("takes the best card, not the worst", () => {
    const stacked = free("Stacked Deck");
    const game = makeGame(
      { p1: { hand: [stacked.id], mainDeck: [weak.id, good.id, pricey.id] }, p2: {} },
      defsOf(stacked, good, weak, pricey),
    );
    game.play(stacked.id);
    choiceAmong(game, "mainDeck");
    expect(picked(game)).toEqual(["Good"]);
  });
});

describe("heuristic bot: look, banish one and play it without a named action (Wild Claw)", () => {
  it("picks the card it can pay", () => {
    const claw = free("Wild Claw");
    const game = makeGame(
      { p1: { hand: [claw.id], mainDeck: [pricey.id, poro.id] }, p2: {} },
      defsOf(claw, poro, pricey),
    );
    game.play(claw.id);
    choiceAmong(game, "mainDeck");
    expect(picked(game)).toEqual(["Daring Poro"]);
  });
});

describe("heuristic bot: play a unit from the trash (The Harrowing)", () => {
  it("brings back the strongest unit", () => {
    const harrowing = free("The Harrowing");
    const game = makeGame(
      { p1: { hand: [harrowing.id, small.id, big.id] }, p2: {} },
      defsOf(harrowing, small, big),
    );
    for (const card of [small, big]) toTrash(game, namedIn(game, "p1", "hand", card.id)[0]!, "p1");
    game.play(harrowing.id);
    choiceAmong(game, "trash");
    expect(picked(game)).toEqual(["Big"]);
  });
});

describe("heuristic bot: play a unit from hand through an effect (Here to Help)", () => {
  it("plays the strongest unit", () => {
    const help = free("Here to Help");
    const guard = free("Vanguard Sergeant");
    const game = makeGame(
      { p1: { base: [guard.id], hand: [help.id, small.id, big.id] }, p2: {} },
      defsOf(help, guard, small, big),
    );
    placeAt(game, 0, "p1", namedIn(game, "p1", "base", guard.id));
    game.edit((draft) => void (draft.battlefields[0]!.controller = "p1"));
    game.play(help.id);
    until(game, (decision) => decision.kind === "chooseObjects" && decision.options.length === 2);
    expect(picked(game)).toEqual(["Big"]);
  });
});

describe("heuristic bot: return a card from the trash to hand", () => {
  it("Morbid Return: takes back the best unit", () => {
    const morbid = free("Morbid Return");
    const game = makeGame(
      { p1: { hand: [morbid.id, weak.id, good.id] }, p2: {} },
      defsOf(morbid, weak, good),
    );
    for (const card of [weak, good]) toTrash(game, namedIn(game, "p1", "hand", card.id)[0]!, "p1");
    game.play(morbid.id);
    choiceAmong(game, "trash");
    expect(picked(game)).toEqual(["Good"]);
  });

  it("Shadows of the Past: takes its own units and leaves the opponent's", () => {
    const shadows = free("Shadows of the Past");
    const game = makeGame(
      { p1: { hand: [shadows.id, good.id] }, p2: { hand: [big.id] } },
      defsOf(shadows, good, big),
    );
    toTrash(game, namedIn(game, "p1", "hand", good.id)[0]!, "p1");
    toTrash(game, namedIn(game, "p2", "hand", big.id)[0]!, "p2");
    game.play(shadows.id);
    until(game, (decision) => decision.kind === "chooseObjects");
    expect(picked(game)).toEqual(["Good"]);
  });
});

describe("heuristic bot: cards it gives up keep the opposite sign", () => {
  it("The Candlelit Sanctum: recycles nothing", () => {
    const sanctum = free("The Candlelit Sanctum");
    const attacker = free("Vanguard Sergeant");
    const game = makeGame(
      { p1: { base: [attacker.id], mainDeck: [good.id, weak.id] }, p2: {} },
      defsOf(sanctum, attacker, good, weak),
    );
    becomeField(game, 0, sanctum.name, null);
    conquerWith(game, namedIn(game, "p1", "base", attacker.id));
    choiceAmong(game, "mainDeck");
    expect(picked(game)).toEqual([]);
  });
});

describe("heuristic bot: the same sign in the other pending decisions", () => {
  it("Tornado Warrior: empowers its own unit, not the enemy's", () => {
    const tornado = free("Tornado Warrior");
    const sergeant = free("Vanguard Sergeant");
    const game = makeGame(
      { p1: { base: [sergeant.id], hand: [tornado.id] }, p2: { base: [big.id] } },
      defsOf(tornado, sergeant, big),
    );
    const field = game.state.battlefields[0]!.card;
    const [ally] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", big.id);
    const facedown = hideCard(game, "p1", game.state.players.p1.hand[0]!);
    game.edit((draft) => {
      for (const [seat, id] of [
        ["p1", ally!],
        ["p2", enemy!],
      ] as const) {
        draft.players[seat].base = draft.players[seat].base.filter((card) => card !== id);
        draft.battlefields[0]!.units.push(id);
      }
      draft.battlefields[0]!.controller = "p1";
    });
    game.apply({
      type: "playCard",
      seat: "p1",
      cardId: facedown,
      location: { kind: "battlefield", id: field },
    });
    const decision = until(
      game,
      (pending) => pending.kind === "chooseObjects" && pending.options.includes(enemy!),
    );
    expect(decision.options).toContain(ally);
    expect((botIntent(game) as unknown as { answer: string[] }).answer).not.toContain(enemy);
  });

  it("Mystic Reversal: takes the free new choices", () => {
    const reversal = free("Mystic Reversal");
    const gust = free("Gust");
    const game = makeGame(
      { p1: { hand: [reversal.id], base: [poro.id] }, p2: { hand: [gust.id], base: [poro.id] } },
      defsOf(reversal, gust, poro),
    );
    const [ally] = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 0, "p1", [ally!]);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
      draft.turn.phase = "main";
    });
    game.play(gust.id, { seat: "p2" });
    if (game.state.pendingDecision !== null) game.decide([ally!]);
    game.apply({ type: "passPriority", seat: "p2" });
    game.play(reversal.id, { seat: "p1" });
    until(game, (decision) => decision.kind === "yesNo");
    expect((botIntent(game) as unknown as { answer: boolean }).answer).toBe(true);
  });
});
