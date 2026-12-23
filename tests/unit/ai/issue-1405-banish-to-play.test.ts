/**
 * #1405: "banish one, then play it" (errata): the card picked is banished before
 * it is played, so the bot picks only a card it can pay, and picks none otherwise.
 */

import { describe, expect, it } from "vitest";
import { botInput, botRng, heuristicBot } from "@/lib/sim/ai";
import type { CardDefinition, CardInstanceId } from "@/lib/sim/engine";
import {
  conquerWith,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  type Game,
} from "../scripts/errata/helpers";
import { setPool } from "../scripts/lot-337/helpers";

const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
/** Costs 2: payable with no runes only through Void Rush's discount. */
const cheap: CardDefinition = { ...poro, id: "cheap", name: "Cheap", energyCost: 2, might: 1 };
const pricey: CardDefinition = { ...poro, id: "pricey", name: "Pricey", energyCost: 9, might: 9 };

/** Drives to the first object choice among Main Deck cards and returns the bot's pick by name. */
function botPick(game: Game): string[] {
  for (let guard = 0; guard < 60; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision === null) {
      game.passBoth();
      continue;
    }
    const deck = game.state.players.p1.mainDeck as readonly string[];
    if (decision.kind === "chooseObjects" && deck.includes(decision.options[0] as string)) {
      const input = botInput(game.state, "p1", game.defs, {
        rng: botRng(1, "p1", game.state.seq),
      });
      const intent = heuristicBot.choose(input);
      expect(intent.type).toBe("decide");
      const answer = (intent as unknown as { answer: CardInstanceId[] }).answer;
      return answer.map((id) => game.defs[game.state.cards[id]!.defId]!.name);
    }
    if (decision.kind === "yesNo") game.decide(decision.options.includes(true));
    else if (decision.kind === "orderItems") game.decide([...(decision.options as string[])]);
    else game.decide([decision.options[0] as string]);
  }
  throw new Error("No choice among Main Deck cards was asked");
}

describe("heuristic bot: banish one, then play it", () => {
  const rush = free("Void Rush");
  const voidRush = (deck: CardDefinition[]) => {
    const game = makeGame(
      { p1: { hand: [rush.id], mainDeck: deck.map((card) => card.id) }, p2: {} },
      defsOf(rush, cheap, pricey),
    );
    game.play(rush.id);
    return game;
  };

  it("Void Rush: picks the card the discount makes payable", () => {
    expect(botPick(voidRush([pricey, cheap]))).toEqual(["Cheap"]);
  });

  it("Void Rush: picks none when nothing can be paid", () => {
    expect(botPick(voidRush([pricey, pricey]))).toEqual([]);
  });

  const burrower = def("Rek'sai - Void Burrower");
  const conquer = (deck: CardDefinition[]) => {
    const game = makeGame(
      { p1: { base: [burrower.id, sergeant.id], mainDeck: deck.map((card) => card.id) }, p2: {} },
      defsOf(burrower, sergeant, poro, pricey),
    );
    conquerWith(game, namedIn(game, "p1", "base", sergeant.id));
    return game;
  };

  it("Rek'sai - Void Burrower: picks the payable card", () => {
    expect(botPick(conquer([pricey, poro]))).toEqual(["Daring Poro"]);
  });

  it("Rek'sai - Void Burrower: picks none when nothing can be paid", () => {
    expect(botPick(conquer([pricey, pricey]))).toEqual([]);
  });

  it("Baited Hook: picks the unit to play for free", () => {
    const hook = free("Baited Hook");
    const game = makeGame(
      {
        p1: { hand: [hook.id], base: [sergeant.id], mainDeck: [poro.id, poro.id] },
        p2: {},
      },
      defsOf(hook, sergeant, poro),
    );
    setPool(game, 1, { order: 1 });
    game.play(hook.id);
    game.passBoth();
    const [hookId] = namedIn(game, "p1", "base", hook.id);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: hookId!,
      abilityId: "killLookPlay",
    });
    expect(botPick(game)).toEqual(["Daring Poro"]);
  });
});

/** The bot's answers to the choices made as `card` is played, by card name and owner. */
function picksAsPlayed(game: Game, card: CardDefinition): string[] {
  game.play(card.id);
  const picked: string[] = [];
  for (let guard = 0; guard < 10 && game.state.pendingDecision?.kind === "chooseObjects"; guard++) {
    const input = botInput(game.state, "p1", game.defs, {
      rng: botRng(1, "p1", game.state.seq),
    });
    const intent = heuristicBot.choose(input) as unknown as { answer: CardInstanceId[] };
    for (const id of intent.answer) {
      const instance = game.state.cards[id]!;
      picked.push(`${instance.controller}:${game.defs[instance.defId]!.name}`);
    }
    game.decide(intent.answer);
  }
  return picked;
}

describe('heuristic bot: "up to one" chosen as the spell is played', () => {
  const sword = free("Long Sword");

  it("Salvage kills the opponent's gear and never its own", () => {
    const salvage = free("Salvage");
    const orb = free("Orb of Regret");
    const game = (p2: string[]) =>
      makeGame(
        { p1: { hand: [salvage.id], base: [orb.id], mainDeck: [poro.id] }, p2: { base: p2 } },
        defsOf(salvage, orb, sword, poro),
      );
    expect(picksAsPlayed(game([sword.id]), salvage)).toEqual(["p2:Long Sword"]);
    expect(picksAsPlayed(game([]), salvage)).toEqual([]);
  });

  it("Relentless Pursuit attaches its own Equipment", () => {
    const pursuit = free("Relentless Pursuit");
    const game = makeGame(
      { p1: { hand: [pursuit.id], base: [poro.id, sword.id] }, p2: {} },
      defsOf(pursuit, poro, sword),
    );
    // The only friendly unit is chosen for it; only the Equipment is asked.
    expect(picksAsPlayed(game, pursuit)).toEqual(["p1:Long Sword"]);
  });
});
