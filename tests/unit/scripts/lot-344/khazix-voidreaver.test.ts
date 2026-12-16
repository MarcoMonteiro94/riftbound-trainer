import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  dummy,
  free,
  makeGame,
  mightOf,
  namedIn,
  placeAt,
  playOut,
  rejectionOf,
  runCombat,
} from "./helpers";

const khazix = free("Kha'Zix - Voidreaver");
const attacker = dummy("attacker", 6);
const weak = dummy("weak", 1);
const ally = dummy("ally", 3);
const exhaustedEnemy = dummy("exhausted-enemy", 2);
const defs = defsOf(khazix, attacker, weak, ally, exhaustedEnemy);

describe("Kha'Zix - Voidreaver: win combat -> 1 XP; spend 1 XP exhaust -> Buff a unit; spend 2 XP exhaust -> move an exhausted friendly battlefield unit to base.", () => {
  it("is registered with the win-combat XP trigger and two activated abilities", () => {
    expect(CARD_SCRIPTS["Kha'Zix - Voidreaver"]!.abilities).toMatchObject([
      {
        kind: "triggered",
        trigger: { event: "combatEnded", player: "you" },
        effect: { kind: "gainXp", amount: 1 },
      },
      {
        kind: "activated",
        cost: { spendXp: 1, exhaustSelf: true },
      },
      {
        kind: "activated",
        cost: { spendXp: 2, exhaustSelf: true },
      },
    ]);
  });

  it("gains 1 XP when you win a combat", () => {
    const game = makeGame(
      { p1: { legend: khazix.id, base: [attacker.id] }, p2: { base: [weak.id] } },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", attacker.id);
    const [enemy] = namedIn(game, "p2", "base", weak.id);
    placeAt(game, 0, "p2", [enemy!]);
    runCombat(game, [unit!], 0);
    expect(game.state.players.p1.xp).toBe(1);
  });

  it("spends 1 XP and exhausts to Buff a unit", () => {
    const game = makeGame({ p1: { legend: khazix.id, base: [ally.id] } }, defs);
    const legend = game.state.players.p1.legendZone[0]!;
    const [unit] = namedIn(game, "p1", "base", ally.id);
    game.edit((draft) => {
      draft.players.p1.xp = 1;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: legend,
      abilityId: "spendXpBuffUnit",
    });
    playOut(game, { pick: () => [unit!] });
    expect(game.state.players.p1.xp ?? 0).toBe(0);
    expect(game.state.cards[legend]!.exhausted).toBe(true);
    expect(mightOf(game, unit!)).toBe(4);
  });

  it("spends 2 XP and exhausts to move an exhausted friendly battlefield unit to base", () => {
    const game = makeGame({ p1: { legend: khazix.id, base: [ally.id] } }, defs);
    const legend = game.state.players.p1.legendZone[0]!;
    const [unit] = namedIn(game, "p1", "base", ally.id);
    placeAt(game, 0, "p1", [unit!]);
    game.edit((draft) => {
      draft.players.p1.xp = 2;
      draft.cards[unit!]!.exhausted = true;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: legend,
      abilityId: "spendXpMoveExhaustedToBase",
    });
    playOut(game, { pick: () => [unit!] });
    expect(game.state.players.p1.xp ?? 0).toBe(0);
    expect(game.state.cards[legend]!.exhausted).toBe(true);
    expect(game.state.players.p1.base).toContain(unit);
    expect(game.state.battlefields[0]!.units).not.toContain(unit);
  });

  it("rejects the XP abilities without enough XP", () => {
    const game = makeGame({ p1: { legend: khazix.id, base: [ally.id] } }, defs);
    const legend = game.state.players.p1.legendZone[0]!;
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: legend,
          abilityId: "spendXpBuffUnit",
        }),
      ).code,
    ).toBe("cannot_pay_cost");
  });

  it("offers only exhausted friendly units at a battlefield for the move ability", () => {
    const game = makeGame(
      { p1: { legend: khazix.id, base: [ally.id] }, p2: { base: [exhaustedEnemy.id] } },
      defs,
    );
    const legend = game.state.players.p1.legendZone[0]!;
    const [ready] = namedIn(game, "p1", "base", ally.id);
    const [enemy] = namedIn(game, "p2", "base", exhaustedEnemy.id);
    placeAt(game, 0, "p1", [ready!]);
    placeAt(game, 1, "p2", [enemy!]);
    game.edit((draft) => {
      draft.players.p1.xp = 2;
      draft.cards[enemy!]!.exhausted = true;
    });
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: legend,
          abilityId: "spendXpMoveExhaustedToBase",
        }),
      ).code,
    ).toBe("no_legal_targets");
  });
});
