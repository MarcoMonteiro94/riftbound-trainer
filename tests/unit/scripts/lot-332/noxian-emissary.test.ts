import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, type Game } from "./helpers";

const emissary = free("Noxian Emissary");
const vengeance = free("Vengeance");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(emissary, vengeance, sergeant);

function empower(game: Game, id: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: id as never,
    abilityId: "kw:empower:0",
  });
}

function killWithVengeance(game: Game, target: string) {
  game.play(vengeance.id);
  if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([target]);
  resolveAll(game);
}

describe("Noxian Emissary: Empower [1][order]; Empowered Deathknell: play two Recruit tokens.", () => {
  it("is registered with Empower and the Empowered Deathknell", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Noxian Emissary")).toBe(true);
    expect(CARD_SCRIPTS["Noxian Emissary"]!.keywords?.[0]).toEqual({
      id: "empower",
      value: { energy: 1, power: ["order"] },
    });
    expect(CARD_SCRIPTS["Noxian Emissary"]!.keywords?.[1]).toMatchObject({
      id: "deathknell",
      ability: {
        kind: "triggered",
        trigger: {
          event: "unitKilled",
          filter: { self: true },
          condition: { kind: "sourceEmpowered" },
        },
        effect: { kind: "playToken", token: "Recruit", count: 2, location: "base" },
      },
    });
  });

  it("pays [1][order] to Empower and plays two 1 Might Recruits when it dies Empowered", () => {
    const game = makeGame(
      {
        p1: { base: [emissary.id], hand: [vengeance.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", emissary.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.order = 1;
    });
    empower(game, unit!);
    resolveAll(game);
    expect(game.state.cards[unit!]!.empowered).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.order ?? 0).toBe(0);

    killWithVengeance(game, unit!);
    expect(namedIn(game, "p1", "trash", emissary.id)).toHaveLength(1);
    const tokens = namedIn(game, "p1", "base", "token:Recruit");
    expect(tokens).toHaveLength(2);
    for (const token of tokens) {
      expect(game.defs[game.state.cards[token]!.defId]).toMatchObject({
        might: 1,
        tags: ["Recruit"],
      });
    }
  });

  it("plays no tokens when it dies while not Empowered", () => {
    const game = makeGame({ p1: { base: [emissary.id], hand: [vengeance.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", emissary.id);
    killWithVengeance(game, unit!);
    expect(namedIn(game, "p1", "trash", emissary.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", "token:Recruit")).toHaveLength(0);
  });

  it("rejects Empower without Order Power", () => {
    const game = makeGame({ p1: { base: [emissary.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", emissary.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
    });
    expect(rejectionOf(() => empower(game, unit!)).code).toBe("cannot_pay_cost");
  });
});
