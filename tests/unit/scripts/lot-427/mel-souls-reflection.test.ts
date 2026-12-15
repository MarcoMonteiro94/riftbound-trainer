import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, legalIntents } from "@/lib/sim/engine";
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

const mel = free("Mel - Soul's Reflection");
const kinkou = free("Kinkou Lifeblade");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(mel, kinkou, sergeant, poro);
const providers = DEFAULT_RULES.effectProviders;

function activateMel(game: Game, legend: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: legend as never,
    abilityId: "disempowerGiveMinusTwo",
  });
}

describe("Mel - Soul's Reflection: when you empower something else, empower me; disempower me, exhaust: give a unit at a battlefield -2 Might this turn.", () => {
  it("is registered with the empower trigger and the disempower-exhaust ability", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Mel - Soul's Reflection")).toBe(true);
    expect(CARD_SCRIPTS["Mel - Soul's Reflection"]!.abilities).toMatchObject([
      {
        kind: "triggered",
        trigger: { event: "becameEmpowered", player: "you", filter: { not: { self: true } } },
        effect: { kind: "empower", target: "self" },
      },
      {
        kind: "activated",
        cost: { disempowerSelf: true, exhaustSelf: true },
      },
    ]);
  });

  it("empowers Mel when its controller empowers another object", () => {
    const game = makeGame({ p1: { legend: mel.id, base: [kinkou.id] } }, defs);
    const [legend] = namedIn(game, "p1", "legendZone", mel.id);
    const [ally] = namedIn(game, "p1", "base", kinkou.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: ally!,
      abilityId: "kw:empower:0",
    });
    resolveAll(game);
    expect(game.state.cards[ally!]!.empowered).toBe(true);
    expect(game.state.cards[legend!]!.empowered).toBe(true);
  });

  it("does not empower Mel when the opponent empowers something", () => {
    const game = makeGame({ p1: { legend: mel.id }, p2: { base: [kinkou.id] } }, defs);
    const [legend] = namedIn(game, "p1", "legendZone", mel.id);
    const [foe] = namedIn(game, "p2", "base", kinkou.id);
    game.edit((draft) => {
      draft.runePools.p2.energy = 2;
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    game.apply({
      type: "activateAbility",
      seat: "p2",
      sourceId: foe!,
      abilityId: "kw:empower:0",
    });
    resolveAll(game);
    expect(game.state.cards[foe!]!.empowered).toBe(true);
    expect(game.state.cards[legend!]!.empowered).toBeFalsy();
  });

  it("disempowers Mel and gives -2 Might this turn to a unit at a battlefield", () => {
    const game = makeGame({ p1: { legend: mel.id }, p2: { base: [sergeant.id] } }, defs);
    const [legend] = namedIn(game, "p1", "legendZone", mel.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    game.edit((draft) => {
      draft.cards[legend!]!.empowered = true;
    });
    expect(getMight(game.state, game.defs, enemy!, providers)).toBe(4);
    activateMel(game, legend!);
    if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([enemy!]);
    resolveAll(game);
    expect(game.state.cards[legend!]!.empowered).toBeFalsy();
    expect(game.state.cards[legend!]!.exhausted).toBe(true);
    expect(getMight(game.state, game.defs, enemy!, providers)).toBe(2);
  });

  it("rejects the ability when Mel is not Empowered and does not offer it in legalIntents", () => {
    const game = makeGame({ p1: { legend: mel.id }, p2: { base: [sergeant.id] } }, defs);
    const [legend] = namedIn(game, "p1", "legendZone", mel.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p1", [enemy!]);
    const offered = legalIntents(game.state, "p1", game.defs).some(
      (intent) =>
        intent.type === "activateAbility" && intent.abilityId === "disempowerGiveMinusTwo",
    );
    expect(offered).toBe(false);
    expect(rejectionOf(() => activateMel(game, legend!)).code).toBe("cannot_pay_cost");
  });

  it("only accepts units at a battlefield as targets", () => {
    const game = makeGame({ p1: { legend: mel.id }, p2: { base: [sergeant.id] } }, defs);
    const [legend] = namedIn(game, "p1", "legendZone", mel.id);
    game.edit((draft) => {
      draft.cards[legend!]!.empowered = true;
    });
    expect(rejectionOf(() => activateMel(game, legend!)).code).toBe("no_legal_targets");
  });
});
