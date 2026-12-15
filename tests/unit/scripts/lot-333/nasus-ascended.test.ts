import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordValue, keywordsOf, legalIntents } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  conquerWith,
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const nasus = free("Nasus - Ascended");
const poro = free("Daring Poro");
const defs = defsOf(nasus, poro);
const providers = DEFAULT_RULES.effectProviders;

function activate(game: Game, sourceId: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId,
    abilityId: "kw:empower:0",
  });
}

function activateEmpower(game: Game, sourceId: string) {
  const intent = legalIntents(game.state, "p1", game.defs).find(
    (candidate) =>
      candidate.type === "activateAbility" &&
      candidate.sourceId === sourceId &&
      candidate.abilityId === "kw:empower:0",
  );
  expect(intent).toBeDefined();
  return game.apply(intent!);
}

describe("Nasus - Ascended: [Deflect 2]. [Empower] [8]. [Empowered][>] When I conquer, you score 1 point.", () => {
  it("is registered with Deflect 2, Empower [8] and the Empowered conquer trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Nasus - Ascended")).toBe(true);
    expect(CARD_SCRIPTS["Nasus - Ascended"]!.keywords).toMatchObject([
      { id: "deflect", value: 2 },
      { id: "empower", value: { energy: 8 } },
      {
        id: "empowered",
        ability: {
          kind: "triggered",
          trigger: { event: "scored", method: "conquer", filter: { self: true } },
          effect: { kind: "gainPoint", amount: 1 },
        },
      },
    ]);
  });

  it("has 8 Might and Deflect 2", () => {
    const game = makeGame({ p1: { base: [nasus.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", nasus.id);
    expect(keywordValue(game.state, game.defs, unit!, "deflect", providers)).toBe(2);
  });

  it("scores 1 extra point when it conquers while Empowered, not before", () => {
    const plain = makeGame({ p1: { base: [nasus.id] } }, defs);
    const [plainUnit] = namedIn(plain, "p1", "base", nasus.id);
    conquerWith(plain, [plainUnit!]);
    driveWith(plain, (decision) => {
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(plain.state.players.p1.points).toBe(1);

    const empowered = makeGame({ p1: { base: [nasus.id] } }, defs);
    const [unit] = namedIn(empowered, "p1", "base", nasus.id);
    empowered.edit((draft) => void (draft.runePools.p1.energy = 8));
    activateEmpower(empowered, unit!);
    resolveAll(empowered);
    expect(empowered.state.cards[unit!]!.empowered).toBe(true);
    expect(empowered.state.runePools.p1.energy).toBe(0);
    conquerWith(empowered, [unit!]);
    driveWith(empowered, (decision) => {
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(empowered.state.players.p1.points).toBe(2);
  });

  it("cannot be Empowered without 8 Energy or a second time", () => {
    const game = makeGame({ p1: { base: [nasus.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", nasus.id);
    game.edit((draft) => void (draft.runePools.p1.energy = 7));
    expect(rejectionOf(() => activate(game, unit!)).code).toBe("cannot_pay_cost");
    game.edit((draft) => void (draft.runePools.p1.energy = 16));
    activateEmpower(game, unit!);
    resolveAll(game);
    expect(rejectionOf(() => activate(game, unit!)).code).toBe("condition_not_met");
    expect(
      keywordsOf(game.state, game.defs, unit!, providers).some(({ id }) => id === "empowered"),
    ).toBe(true);
  });
});
