import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const megatusk = free("Megatusk");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(megatusk, poro, sergeant);
const providers = DEFAULT_RULES.effectProviders;
const hasGanking = (game: Game, id: CardInstanceId) =>
  keywordsOf(game.state, game.defs, id, providers).some(({ id }) => id === "ganking");

function staged(xp: number) {
  const game = makeGame(
    { p1: { base: [megatusk.id, poro.id, sergeant.id] }, p2: { base: [sergeant.id] } },
    defs,
  );
  const [self] = namedIn(game, "p1", "base", megatusk.id);
  const [herePoro] = namedIn(game, "p1", "base", poro.id);
  const [baseSergeant] = namedIn(game, "p1", "base", sergeant.id);
  const [enemy] = namedIn(game, "p2", "base", sergeant.id);
  placeAt(game, 0, "p1", [self!, herePoro!]);
  placeAt(game, 0, "p2", [enemy!]);
  game.edit((draft) => {
    draft.players.p1.xp = xp;
  });
  const activate = () =>
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: self!,
      abilityId: "spendXpGanking",
    });
  return {
    game,
    self: self!,
    herePoro: herePoro!,
    baseSergeant: baseSergeant!,
    enemy: enemy!,
    activate,
  };
}

describe("Megatusk: Spend 3 XP: Give your units here [Ganking] this turn.", () => {
  it("is registered with the XP-cost activated ability", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Megatusk")).toBe(true);
    expect(CARD_SCRIPTS["Megatusk"]!.abilities[0]).toMatchObject({
      kind: "activated",
      cost: { spendXp: 3 },
    });
  });

  it("spends 3 XP and gives Ganking only to friendly units at its location", () => {
    const { game, self, herePoro, baseSergeant, enemy, activate } = staged(3);
    activate();
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(0);
    expect(hasGanking(game, self)).toBe(true);
    expect(hasGanking(game, herePoro)).toBe(true);
    expect(hasGanking(game, baseSergeant)).toBe(false);
    expect(hasGanking(game, enemy)).toBe(false);
  });

  it("rejects without 3 XP", () => {
    const { game, activate } = staged(2);
    expect(rejectionOf(activate).code).toBe("cannot_pay_cost");
    expect(game.state.players.p1.xp).toBe(2);
  });
});
