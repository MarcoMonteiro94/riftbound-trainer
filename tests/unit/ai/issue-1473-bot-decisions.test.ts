/**
 * #1473: o bot usa a habilidade da Legend, aceita o Weaponmaster e escolhe os alvos certos.
 *
 * As posições de `tests/fixtures/bot-1473/` saem de partidas reais (heurística × heurística,
 * seeds `908:<oponente>:<i>:<assento>` da investigação): a fixture guarda as jogadas até a
 * decisão que o bot errava, e o teste as repete no motor.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  botInput,
  botRng,
  createHeuristicBot,
  DEFAULT_HEURISTIC_WEIGHTS,
  heuristicBot,
} from "@/lib/sim/ai";
import { LEVEL_NOISE } from "@/lib/sim/ai/levels";
import {
  findTournamentDeck,
  tournamentDeckConfig,
  tournamentDeckDefinitions,
} from "@/lib/sim/cards";
import {
  applyIntent,
  createGame,
  DEFAULT_RULES,
  getMight,
  legalIntents,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { stableHash32 } from "@/server/online/personas/behavior";
import { def, defsOf, makeGame, toBattlefield } from "../scripts/lot-308/helpers";

interface Fixture {
  readonly deck: string;
  readonly opponent: string;
  readonly seat: Seat;
  readonly game: number;
  readonly seq: number;
  readonly intents: readonly IntentInput[];
}

interface Position {
  state: GameState;
  readonly defs: CardDefinitionMap;
  readonly seat: Seat;
  readonly botSeed: number;
}

function position(name: string): Position {
  const url = new URL(`../../fixtures/bot-1473/${name}.json`, import.meta.url);
  const fixture = JSON.parse(readFileSync(url, "utf8")) as Fixture;
  const { seat } = fixture;
  const subject = findTournamentDeck(fixture.deck)!;
  const opponent = findTournamentDeck(fixture.opponent)!;
  const key = `908:${fixture.opponent}:${fixture.game}:${seat}`;
  const decks = seat === "p1" ? [subject, opponent] : [opponent, subject];
  const defs = {
    ...tournamentDeckDefinitions(subject),
    ...tournamentDeckDefinitions(opponent),
  };
  let state = createGame(
    {
      seed: stableHash32(key),
      mode: "duel",
      players: {
        p1: tournamentDeckConfig(decks[0]!),
        p2: tournamentDeckConfig(decks[1]!),
      },
      setup: "interactive",
    },
    defs,
    DEFAULT_RULES,
  );
  for (const intent of fixture.intents) {
    state = applyIntent(state, intent, defs, DEFAULT_RULES, { trusted: true }).state;
  }
  expect(state.seq).toBe(fixture.seq);
  return { state, defs, seat, botSeed: stableHash32(`bot:${key}`) };
}

function legal(pos: Position, seat: Seat): IntentInput[] {
  return legalIntents(pos.state, seat, pos.defs, DEFAULT_RULES, { trusted: true });
}

function ask(pos: Position, seat: Seat = pos.seat): IntentInput {
  const input = botInput(pos.state, seat, pos.defs, {
    rng: botRng(pos.botSeed, seat, pos.state.seq),
    rules: DEFAULT_RULES,
    legal: legal(pos, seat),
  });
  return heuristicBot.choose(input);
}

function apply(pos: Position, intent: IntentInput): void {
  pos.state = applyIntent(pos.state, intent, pos.defs, DEFAULT_RULES, { trusted: true }).state;
}

/** O nome do script da carta (`defId`) de um id do estado. */
const defId = (pos: Position, id: string) => pos.state.cards[id as CardInstanceId]!.defId;

const controller = (pos: Position, id: string) => pos.state.cards[id as CardInstanceId]!.controller;

function answered(intent: IntentInput): string[] {
  if (intent.type !== "decide" || !Array.isArray(intent.answer)) {
    throw new Error(`bot chose ${intent.type}`);
  }
  return intent.answer as string[];
}

/** As cartas que o bot não joga nesta posição (a jogada é legal, e o bot prefere outra). */
function refuses(pos: Position, card: string): void {
  expect(
    legal(pos, pos.seat).some(
      (intent) => intent.type === "playCard" && defId(pos, intent.cardId) === card,
    ),
  ).toBe(true);
  const chosen = ask(pos);
  if (chosen.type === "playCard") expect(defId(pos, chosen.cardId)).not.toBe(card);
}

describe("#1473 C1: a Legend que pede um Equipment jogado no turno", () => {
  // fiora-grand-duelist,p1,2, turno 7, seq 70: gastava as 4 runas em B.F. Sword.
  it("plays an Equipment that leaves energy for the ability and activates it first", () => {
    const pos = position("legend-gear");
    const legendId = pos.state.players[pos.seat].legendZone[0]!;
    // #1489: com 2 Equipment na mesa o Arise! da mão vale mais que a habilidade; sem ele, a
    // posição volta a perguntar só o que este teste mede.
    const me = pos.state.players[pos.seat];
    const hand = me.hand.filter((id) => defId(pos, id) !== "arise");
    pos.state = {
      ...pos.state,
      players: { ...pos.state.players, [pos.seat]: { ...me, hand } },
    };
    const played: string[] = [];
    let activated = false;
    for (let step = 0; step < 40 && !activated; step += 1) {
      const actor = (["p1", "p2"] as const).find((seat) =>
        legal(pos, seat).some((intent) => intent.type !== "concede"),
      )!;
      const intent = ask(pos, actor);
      if (actor === pos.seat) {
        if (intent.type === "endTurn") break;
        if (intent.type === "playCard") played.push(defId(pos, intent.cardId));
        activated = intent.type === "activateAbility" && intent.sourceId === legendId;
      }
      apply(pos, intent);
    }
    expect(activated).toBe(true);
    // Só o Equipment que abre a habilidade foi jogado antes dela.
    expect(played).toHaveLength(1);
    expect(pos.defs[played[0]!]?.tags).toContain("Equipment");
  });
});

describe("#1473 C2: Weaponmaster", () => {
  // reksai-void-burrower,p1,0, turno 11, seq 107: recusava o Eye of the Herald solto.
  it("attaches a loose Equipment", () => {
    const pos = position("weaponmaster-loose");
    const chosen = answered(ask(pos));
    expect(chosen).toHaveLength(1);
    expect(pos.state.cards[chosen[0] as CardInstanceId]!.attachedTo).toBeUndefined();
  });

  // reksai-void-burrower,p1,0, turno 6, seq 43: os dois Equipment já estão anexados.
  it("does not move an attached Equipment", () => {
    expect(answered(ask(position("weaponmaster-move")))).toEqual([]);
  });
});

describe("#1473 C4: alvos", () => {
  // reksai-void-burrower,p1,0, turno 11, seq 111: o Eye of the Herald ia para um token na Base.
  it("equips the best friendly unit, at a battlefield first", () => {
    const pos = position("equip-target");
    const [chosen] = answered(ask(pos));
    const fielded = pos.state.battlefields
      .flatMap((field) => field.units)
      .filter((id) => controller(pos, id) === pos.seat);
    const might = (id: CardInstanceId) =>
      getMight(pos.state, pos.defs, id, DEFAULT_RULES.effectProviders);
    expect(fielded).toContain(chosen);
    expect(might(chosen as CardInstanceId)).toBe(Math.max(...fielded.map(might)));
  });

  it("puts a Quick-Draw Equipment on the friendly unit at a battlefield", () => {
    const shield = def("Protector's Shield");
    const poro = def("Daring Poro");
    const big = def("Pit Rookie");
    const rune = def("Order Rune");
    const defs = defsOf(shield, poro, big, rune);
    const game = makeGame(
      { p1: { hand: [shield.id], base: [big.id, poro.id], runes: [rune.id, rune.id] } },
      defs,
    );
    const atField = game.state.players.p1.base[1]!;
    toBattlefield(game, atField, 0);
    game.apply(
      legalIntents(game.state, "p1", game.defs, DEFAULT_RULES).find(
        (intent) => intent.type === "playCard",
      )!,
    );
    for (let step = 0; step < 5 && game.state.pendingDecision?.kind !== "chooseObjects"; step++) {
      game.apply({ type: "passPriority", seat: "p1" });
    }
    const input = botInput(game.state, "p1", game.defs, { rng: botRng(1, "p1", game.state.seq) });
    expect(answered(heuristicBot.choose(input))).toEqual([atField]);
  });

  // fiora-grand-duelist,p1,1 (Irelia), turno 7, seq 84 e 85: Defiant Dance.
  it("gives the Defiant Dance bonus to a friendly unit", () => {
    const pos = position("might-swing-first");
    const [chosen] = answered(ask(pos));
    expect(controller(pos, chosen!)).toBe(pos.seat);
  });

  it("gives the Defiant Dance penalty to an enemy unit", () => {
    const pos = position("might-swing");
    const [chosen] = answered(ask(pos));
    expect(controller(pos, chosen!)).not.toBe(pos.seat);
  });
});

describe("#1473 C3: mágica contra si mesmo", () => {
  // diana-scorn-of-the-moon,p2,0, turno 3, seq 15: a única unidade é inimiga.
  it("does not give a bonus when only an enemy unit can take it", () => {
    refuses(position("self-buff"), "discipline");
  });

  it("does not do it even with the noise of the levels", () => {
    const pos = position("self-buff");
    const noisy = createHeuristicBot(DEFAULT_HEURISTIC_WEIGHTS, { noise: LEVEL_NOISE.facil });
    for (let seed = 1; seed <= 40; seed += 1) {
      const chosen = noisy.choose(
        botInput(pos.state, pos.seat, pos.defs, {
          rng: botRng(seed, pos.seat, pos.state.seq),
          rules: DEFAULT_RULES,
          legal: legal(pos, pos.seat),
        }),
      );
      if (chosen.type === "playCard") expect(defId(pos, chosen.cardId)).not.toBe("discipline");
    }
  });

  // nasus-curator-of-the-sands,p1,0, turno 7, seq 79: só a própria unidade no campo.
  it("does not kill its own unit when there is no enemy to kill", () => {
    refuses(position("hidden-blade"), "hidden-blade");
  });

  // nasus-curator-of-the-sands,p2,0, turno 4, seq 31: só a própria unidade na mesa.
  it("does not stun its own unit when there is no enemy to stun", () => {
    refuses(position("back-off"), "back-off");
  });
});

describe("#1473 C5: Legend que desvira", () => {
  // reksai-void-burrower,p1,0, turno 7, seq 92: a unidade escolhida já está pronta.
  it("declines to ready a unit that is already ready", () => {
    expect(ask(position("irelia-ready"))).toMatchObject({ type: "decide", answer: false });
  });

  // reksai-void-burrower,p1,0, turno 5, seq 39: a unidade escolhida está virada.
  it("still readies an exhausted unit", () => {
    expect(ask(position("irelia-ready-useful"))).toMatchObject({ type: "decide", answer: true });
  });
});

describe("#1473 C6: unidade antes de gastar a energia", () => {
  // fiora-grand-duelist,p1,1 (Irelia), turno 1, seq 6: Meditation acima de Tideturner.
  it("plays the unit before a spell", () => {
    const pos = position("units-first");
    const chosen = ask(pos);
    expect(chosen.type === "playCard" && defId(pos, chosen.cardId)).toBe("tideturner");
  });
});
