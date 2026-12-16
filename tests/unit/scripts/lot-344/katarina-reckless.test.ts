import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  dummy,
  free,
  hideCard,
  HIDDEN_DUMMY,
  makeGame,
  namedIn,
  playOut,
  resolveAll,
} from "./helpers";

const katarina = free("Katarina - Reckless");
const enemy = dummy("enemy", 3);
const defs = defsOf(katarina, HIDDEN_DUMMY, enemy);

describe("Katarina - Reckless: hide a card -> ready me; play from face down -> deal 2 to an enemy unit.", () => {
  it("is registered with the hide and play-from-facedown triggers", () => {
    expect(CARD_SCRIPTS["Katarina - Reckless"]!.abilities).toMatchObject([
      {
        kind: "triggered",
        trigger: { event: "cardHidden", player: "you" },
        effect: { kind: "ready", target: "self" },
      },
      {
        kind: "triggered",
        trigger: {
          event: "cardPlayed",
          player: "you",
          condition: { kind: "playOrigin", origin: "facedown" },
        },
      },
    ]);
  });

  it("readies when you hide a card", () => {
    const game = makeGame({ p1: { base: [katarina.id], hand: [HIDDEN_DUMMY.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", katarina.id);
    game.edit((draft) => {
      draft.cards[id!]!.exhausted = true;
    });
    const handCard = game.state.players.p1.hand[0]!;
    hideCard(game, "p1", handCard);
    playOut(game);
    expect(game.state.cards[id!]!.exhausted).toBe(false);
  });

  it("deals 2 to an enemy unit when you play a card from face down", () => {
    const game = makeGame(
      {
        p1: { base: [katarina.id], hand: [HIDDEN_DUMMY.id] },
        p2: { base: [enemy.id, enemy.id] },
      },
      defs,
    );
    const enemies = namedIn(game, "p2", "base", enemy.id);
    const handCard = game.state.players.p1.hand[0]!;
    const facedown = hideCard(game, "p1", handCard);
    let offered: readonly string[] = [];
    game.apply({ type: "playCard", seat: "p1", cardId: facedown });
    playOut(game, {
      pick: (options) => {
        offered = options;
        return [enemies[0]!];
      },
    });
    expect([...offered].sort()).toEqual([...enemies].sort());
    expect(game.state.cards[enemies[0]!]!.damage).toBe(2);
    expect(game.state.cards[enemies[1]!]!.damage).toBe(0);
  });

  it("offers only enemy units as targets", () => {
    const game = makeGame(
      {
        p1: { base: [katarina.id], hand: [HIDDEN_DUMMY.id] },
        p2: { base: [enemy.id] },
      },
      defs,
    );
    const [katarinaId] = namedIn(game, "p1", "base", katarina.id);
    const [enemyId] = namedIn(game, "p2", "base", enemy.id);
    const handCard = game.state.players.p1.hand[0]!;
    const facedown = hideCard(game, "p1", handCard);
    game.apply({ type: "playCard", seat: "p1", cardId: facedown });
    playOut(game, {
      pick: (options) => {
        expect([...options]).toEqual([enemyId]);
        expect(options).not.toContain(katarinaId);
        return [enemyId!];
      },
    });
    expect(game.state.cards[enemyId!]!.damage).toBe(2);
  });

  it("does not deal damage when the card is played from hand", () => {
    const game = makeGame(
      { p1: { base: [katarina.id], hand: [HIDDEN_DUMMY.id] }, p2: { base: [enemy.id] } },
      defs,
    );
    const [enemyId] = namedIn(game, "p2", "base", enemy.id);
    game.play(HIDDEN_DUMMY.id);
    resolveAll(game);
    expect(game.state.cards[enemyId!]!.damage).toBe(0);
  });
});
