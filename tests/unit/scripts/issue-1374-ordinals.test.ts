/**
 * #1374: os gatilhos ordinais (`first`/`nth`) leem os contadores do turno.
 * `turnCounters` é um objeto comum novo criado no draft a cada início de
 * turno; a leitura rápida antiga devolvia esse objeto por referência, então o
 * "antes" e o "depois" do mesmo evento eram o mesmo objeto. Frigid Jewel
 * disparava na primeira compra do turno; aqui ficam conferidas as cinco cartas
 * do catálogo que usam `first`/`nth`, inclusive a virada de turno.
 */

import { describe, expect, it } from "vitest";
import { type CardDefinition, getMight } from "@/lib/sim/engine";
import {
  def,
  defsOf,
  driveWith,
  free,
  gearDef,
  makeGame,
  namedIn,
  placeAt,
  setExhausted,
  unitDef,
  type Decision,
  type Game,
} from "./lot-349/helpers";

const simple = (
  id: string,
  type: CardDefinition["type"],
  extra: Partial<CardDefinition> = {},
): CardDefinition => ({
  id,
  name: id,
  type,
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  ...(type === "unit" ? { might: 1 } : {}),
  ...extra,
});

const filler = simple("filler", "unit");
const deck = (n = 14) => Array<string>(n).fill(filler.id);

function settle(game: Game, answer: (decision: Decision) => unknown = () => []): void {
  driveWith(game, answer);
}

function endRound(game: Game): void {
  game.apply({ type: "endTurn", seat: "p1" });
  game.apply({ type: "endTurn", seat: "p2" });
}

describe("ordinal triggers after the turn-counter reset (#1374)", () => {
  it("Frigid Jewel: no trigger on the turn-start draw, triggers on the second draw, not the third", () => {
    const jewel = free("Frigid Jewel");
    const ally = simple("ally", "unit", { might: 1 });
    const drawOne = simple("drawOne", "spell", { effect: { kind: "draw", amount: 1 } });
    const game = makeGame(
      {
        p1: {
          base: [jewel.id, ally.id, ally.id],
          hand: [drawOne.id, drawOne.id, drawOne.id],
          mainDeck: deck(),
        },
        p2: { mainDeck: deck() },
      },
      defsOf(jewel, ally, drawOne, filler),
    );
    const allies = namedIn(game, "p1", "base", ally.id);
    const ability = "p1:frigid-jewel:secondDrawGiveMight";
    const mightOfCard = (id: (typeof allies)[number], g = game) =>
      getMight(g.state, g.defs, id, undefined);

    // Vira para o turno seguinte: a compra automática é a primeira do turno.
    endRound(game);
    expect(game.state.turnCounters.drawn.p1).toBe(1);
    expect(game.state.pendingDecision).toBeNull();
    expect(mightOfCard(allies[0]!)).toBe(1);
    expect(game.state.turnCounters.abilityPlayed[ability] ?? 0).toBe(0);

    // Segunda compra do turno (feitiço): pergunta a unidade e dá +2.
    const decisions: string[] = [];
    game.play(drawOne.id);
    settle(game, (decision) => {
      decisions.push(decision.kind);
      return [allies[0]!];
    });
    expect(decisions).toEqual(["chooseObjects"]);
    expect(game.state.turnCounters.drawn.p1).toBe(2);
    expect(game.state.turnCounters.abilityPlayed[ability]).toBe(1);
    expect(mightOfCard(allies[0]!)).toBe(3);
    expect(mightOfCard(allies[1]!)).toBe(1);

    // Terceira compra do turno: não dispara de novo.
    const extra: string[] = [];
    game.play(drawOne.id);
    settle(game, (decision) => {
      extra.push(decision.kind);
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(extra).toEqual([]);
    expect(game.state.turnCounters.drawn.p1).toBe(3);
    expect(game.state.turnCounters.abilityPlayed[ability]).toBe(1);
    expect(mightOfCard(allies[0]!)).toBe(3);
  });

  it("Astral Heron: the first card of a new turn triggers again", () => {
    const heron = free("Astral Heron");
    const card = simple("card", "unit");
    const game = makeGame(
      {
        p1: { base: [heron.id], hand: [card.id, card.id], mainDeck: deck() },
        p2: { mainDeck: deck() },
      },
      defsOf(heron, card, filler),
    );
    const [heronId] = namedIn(game, "p1", "base", heron.id);
    placeAt(game, 0, "p1", [heronId!]);
    game.play(card.id);
    settle(game);
    expect(game.state.delayed.length).toBeGreaterThan(0);
    endRound(game);
    expect(game.state.delayed).toHaveLength(0);
    game.play(card.id);
    settle(game);
    expect(game.state.delayed.length).toBeGreaterThan(0);
  });

  it("Darius - Trifarian: triggers on the second card of each turn, after the reset", () => {
    const darius = def("Darius - Trifarian");
    const card = simple("card", "unit");
    const game = makeGame(
      {
        p1: { base: [darius.id], hand: [card.id, card.id, card.id, card.id], mainDeck: deck() },
        p2: { mainDeck: deck() },
      },
      defsOf(darius, card, filler),
    );
    const [dariusId] = namedIn(game, "p1", "base", darius.id);
    const might = () => getMight(game.state, game.defs, dariusId!, undefined);
    expect(might()).toBe(5);
    game.play(card.id);
    settle(game);
    expect(might()).toBe(5);
    game.play(card.id);
    settle(game);
    expect(might()).toBe(7);
    endRound(game);
    expect(might()).toBe(5);
    game.play(card.id);
    settle(game);
    expect(might()).toBe(5);
    game.play(card.id);
    settle(game);
    expect(might()).toBe(7);
  });

  it("Wraith of Echoes: draws on the first friendly death of each turn, after the reset", () => {
    const wraith = free("Wraith of Echoes");
    const victim = simple("victim", "unit", { might: 1 });
    const killFriendly = simple("killFriendly", "spell", {
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "kill", target: { bound: "unit" } },
        ],
      },
    });
    const game = makeGame(
      {
        p1: {
          base: [wraith.id, victim.id, victim.id, victim.id, victim.id],
          hand: [killFriendly.id, killFriendly.id, killFriendly.id, killFriendly.id],
          mainDeck: deck(20),
        },
        p2: { mainDeck: deck(20) },
      },
      defsOf(wraith, victim, killFriendly, filler),
    );
    const victims = namedIn(game, "p1", "base", victim.id);
    const kill = (target: (typeof victims)[number]) => {
      game.play(killFriendly.id);
      driveWith(game, (decision) => {
        expect(decision.kind).toBe("chooseObjects");
        return [target];
      });
    };
    const initial = game.state.players.p1.hand.length;
    kill(victims[0]!);
    expect(game.state.players.p1.hand.length).toBe(initial);
    kill(victims[1]!);
    expect(game.state.players.p1.hand.length).toBe(initial - 1);

    endRound(game);
    const secondTurn = game.state.players.p1.hand.length;
    kill(victims[2]!);
    expect(game.state.players.p1.hand.length).toBe(secondTurn);
    kill(victims[3]!);
    expect(game.state.players.p1.hand.length).toBe(secondTurn - 1);
  });

  it("Jayce - Brilliant Inventor: the first gear of a new turn triggers again", () => {
    const jayce = free("Jayce - Brilliant Inventor");
    const poro = free("Daring Poro");
    const ally = unitDef("jayce-ally", 1);
    const gear = gearDef("jayce-gear");
    const game = makeGame(
      {
        p1: {
          base: [jayce.id, poro.id, ally.id],
          hand: [gear.id, gear.id, gear.id],
          mainDeck: deck(),
        },
        p2: { mainDeck: deck() },
      },
      defsOf(jayce, poro, ally, gear, filler),
    );
    const [poroId] = namedIn(game, "p1", "base", poro.id);
    const [allyId] = namedIn(game, "p1", "base", ally.id);
    setExhausted(game, poroId!, true);
    setExhausted(game, allyId!, true);
    const answer = (decisions: string[]) => (decision: Decision) => {
      decisions.push(decision.kind);
      if (decision.kind === "yesNo") return true;
      if (decision.kind === "chooseObjects") return [poroId!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    };

    const first: string[] = [];
    game.play(gear.id);
    driveWith(game, answer(first));
    expect(first).toContain("yesNo");
    expect(game.state.cards[poroId!]!.exhausted).toBe(false);

    setExhausted(game, poroId!, true);
    const second: string[] = [];
    game.play(gear.id);
    driveWith(game, answer(second));
    expect(second).not.toContain("yesNo");

    endRound(game);
    setExhausted(game, poroId!, true);
    const nextTurn: string[] = [];
    game.play(gear.id);
    driveWith(game, answer(nextTurn));
    expect(nextTurn).toContain("yesNo");
  });
});
