import { describe, expect, it } from "vitest";
import { hashState, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  def,
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  placeAt,
  settle,
  type Game,
} from "../lot-336/helpers";

const tf = free("Twisted Fate - Gambler");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const gust = free("Gust");
const furyRune = def("Fury Rune");
const mindRune = def("Mind Rune");
const orderRune = def("Order Rune");
const bodyRune = def("Body Rune");
const defs = defsOf(tf, sergeant, poro, gust, furyRune, mindRune, orderRune, bodyRune);

function stage(runeDeck: readonly string[], enemiesHere = 2, enemiesAway = 1) {
  const game = makeGame(
    {
      p1: { base: [tf.id], mainDeck: Array<string>(5).fill(gust.id), runeDeck },
      p2: { base: [sergeant.id, sergeant.id, sergeant.id, poro.id], mainDeck: [] },
    },
    defs,
  );
  const [attacker] = namedIn(game, "p1", "base", tf.id);
  const enemies = namedIn(game, "p2", "base", sergeant.id);
  placeAt(game, 0, "p2", enemies.slice(0, enemiesHere));
  placeAt(game, 1, "p2", enemies.slice(enemiesHere, enemiesHere + enemiesAway));
  // Give p1 a unit at its base so the attack still starts a Combat.
  game.edit((draft) => {
    draft.battlefields[0]!.controller = "p2";
  });
  attack(game, [attacker!]);
  settle(game);
  return game;
}

function finish(game: Game, pick?: (options: readonly CardInstanceId[]) => CardInstanceId) {
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") {
      const options = decision.options as readonly CardInstanceId[];
      return [pick ? pick(options) : options[0]!];
    }
    if (decision.kind === "orderItems") return decision.options as string[];
    if (decision.kind === "yesNo") return true;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("Twisted Fate - Gambler: when I attack, reveal and recycle the top rune, then act by its domain.", () => {
  it("is registered with the attack trigger and the three domain branches", () => {
    const ability = CARD_SCRIPTS["Twisted Fate - Gambler"]!.abilities[0]!;
    expect(ability).toMatchObject({
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
    });
    const effect = ability.kind === "triggered" ? ability.effect : undefined;
    expect(effect?.kind).toBe("sequence");
    expect(effect?.kind === "sequence" && effect.steps[0]).toMatchObject({
      kind: "revealTopRune",
      bind: "runeDomain",
    });
  });

  it("Fury: deals 2 to a chosen enemy unit here and 1 to every other enemy unit here, then recycles the rune", () => {
    const game = stage([furyRune.id, bodyRune.id], 2, 1);
    const [first, second] = game.state.battlefields[0]!.units;
    const away = game.state.battlefields[1]!.units[0]!;
    finish(game, (options) => {
      expect([...options].sort()).toEqual([first!, second!].sort());
      expect(options).not.toContain(away);
      return first!;
    });
    expect(game.state.cards[first!]!.damage).toBe(2);
    expect(game.state.cards[second!]!.damage).toBe(1);
    expect(game.state.cards[away]!.damage).toBe(0);
    const deck = game.state.players.p1.runeDeck;
    expect(deck).toHaveLength(2);
    expect(game.state.cards[deck[deck.length - 1]!]!.defId).toBe(furyRune.id);
    expect(game.state.cards[deck[0]!]!.defId).toBe(bodyRune.id);
  });

  it("Mind: draws 1 and recycles the revealed rune", () => {
    const game = stage([mindRune.id, bodyRune.id], 1, 0);
    finish(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(game.state.players.p1.mainDeck).toHaveLength(4);
    expect(game.state.cards[game.state.players.p1.runeDeck.at(-1)!]!.defId).toBe(mindRune.id);
  });

  it("Order: stuns an enemy unit anywhere", () => {
    const game = stage([orderRune.id, bodyRune.id], 1, 1);
    const here = game.state.battlefields[0]!.units[0]!;
    const away = game.state.battlefields[1]!.units[0]!;
    finish(game, (options) => options.find((id) => id === away) ?? options[0]!);
    expect(game.state.cards[away]!.stunned).toBe(true);
    expect(game.state.cards[here]!.stunned).not.toBe(true);
    expect(game.state.cards[game.state.players.p1.runeDeck.at(-1)!]!.defId).toBe(orderRune.id);
  });

  it("another domain does nothing and still recycles the rune", () => {
    const game = stage([bodyRune.id, furyRune.id], 1, 0);
    resolveWithNoDecisions(game);
    const enemy = game.state.battlefields[0]!.units[0]!;
    expect(game.state.cards[enemy]!.damage).toBe(0);
    expect(game.state.players.p1.hand).toHaveLength(0);
    expect(game.state.cards[game.state.players.p1.runeDeck.at(-1)!]!.defId).toBe(bodyRune.id);
  });

  it("an empty Rune Deck reveals nothing and resolves without error", () => {
    const game = stage([], 1, 0);
    resolveWithNoDecisions(game);
    expect(game.state.cards[game.state.battlefields[0]!.units[0]!]!.damage).toBe(0);
    expect(game.state.players.p1.runeDeck).toHaveLength(0);
  });

  it("is deterministic across replays", () => {
    const run = () => {
      const game = stage([furyRune.id, bodyRune.id], 2, 1);
      const first = game.state.battlefields[0]!.units[0]!;
      finish(game, () => first);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});

function resolveWithNoDecisions(game: Game) {
  driveWith(game, (decision) => {
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}
